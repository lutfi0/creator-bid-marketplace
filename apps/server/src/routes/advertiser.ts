import { match, perCreatorCapMinor, selectWinners, type CampaignTerms, type Requirement } from '@bidbrief/domain';
import { dispatchOutbox, publish, toProfile, toTerms, withTransaction } from '@bidbrief/infra';
import type { FastifyInstance } from 'fastify';
import type { Deps } from '../app';
import { invalid, notFound } from '../errors';
import { advertiserCampaignParams, campaignInput, idParam, termsInput } from '../schemas';
import { advertiserExtraActivity, privateCampaignIds } from '../services/direct-activity';
import * as store from '../store';
import { getPayment } from '../store/payments';
import { ensureIntent, startCampaign } from './payments';
import { advertiserBidView, advertiserCampaignView, closedSummary, moneyMovementView, summaryView } from '../views';

/** Shortest and longest bidding window, in seconds. */
const MIN_WINDOW = 60;
const MAX_WINDOW = 60 * 24 * 3600;

export function registerAdvertiserRoutes(fastify: FastifyInstance, deps: Deps): void {
  /**
   * What a set of terms would mean before the campaign is published: how many creators match,
   * what blocks the others, and how far the budget goes at the target CPM.
   */
  fastify.post('/api/campaigns/preview', async (request) => {
    const input = termsInput.parse(request.body);
    const terms: CampaignTerms = { ...input, feeBps: deps.feeBps };
    const creators = await store.listCreators(deps.pool);
    const matches = creators.map((creator) => match(terms, toProfile(creator)));
    const eligible = matches.filter((m) => m.eligible);

    const blockers: Partial<Record<Requirement, number>> = {};
    for (const m of matches) {
      // A creator on another platform or in another market is not "blocked", they are out of scope.
      if (m.failed.includes('platform') || m.failed.includes('market')) continue;
      for (const requirement of m.failed) blockers[requirement] = (blockers[requirement] ?? 0) + 1;
    }

    // If every eligible creator bid their suggested price, who would the budget reach?
    const atSuggested = selectWinners(
      terms,
      eligible.map((m, index) => ({
        id: String(index).padStart(6, '0'),
        amountMinor: m.quote.suggestedMinor,
        expectedViews: m.quote.expectedViews,
        qualityFactor: m.quote.qualityFactor,
        placedAt: '',
      })),
    );
    const suggested = eligible.map((m) => m.quote.suggestedMinor).sort((a, b) => a - b);

    return {
      feeBps: deps.feeBps,
      creatorCapMinor: perCreatorCapMinor(terms),
      creatorsOnPlatformAndMarket: matches.filter((m) => !m.failed.includes('platform') && !m.failed.includes('market')).length,
      eligibleCreators: eligible.length,
      cappedCreators: eligible.filter((m) => m.quote.ceilingReason === 'creator_cap').length,
      blockers,
      medianSuggestedMinor: suggested.length > 0 ? (suggested[Math.floor((suggested.length - 1) / 2)] as number) : null,
      atSuggestedPrices: summaryView(atSuggested, eligible.length),
    };
  });

  /** What happened recently on this advertiser's campaigns, newest first. */
  fastify.get('/api/advertisers/:id/activity', async (request) => {
    const { id } = idParam.parse(request.params);
    if (!(await store.getAdvertiser(deps.pool, id))) throw notFound('Advertiser');
    const [allRows, extra, hidden] = await Promise.all([
      store.listAdvertiserActivity(deps.pool, id),
      advertiserExtraActivity(deps.pool, id),
      privateCampaignIds(deps.pool, id),
    ]);
    // A direct deal is reported as the offer it was, not a second time as a campaign that closed.
    const rows = allRows.filter((row) => !(row.kind === 'campaign_closed' && hidden.has(row.campaign_id)));
    const own = rows.map((row) => ({
      kind: row.kind,
      at: row.at,
      campaignId: row.campaign_id,
      bidId: row.bid_id,
      title: row.title,
      currency: row.currency,
      count: row.count,
      winners: row.winners,
      spentMinor: row.spent_minor,
      handle: row.handle,
      url: row.url,
      deadline: row.deadline,
    }));
    return [...own, ...extra].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 24);
  });

  fastify.get('/api/advertisers/:id/campaigns', async (request) => {
    const { id } = idParam.parse(request.params);
    if (!(await store.getAdvertiser(deps.pool, id))) throw notFound('Advertiser');
    const campaigns = await store.listAdvertiserCampaigns(deps.pool, id);
    return campaigns.map((campaign) => ({
      ...advertiserCampaignView(campaign),
      bids: campaign.bid_count,
      result: campaign.status === 'closed' ? closedSummary(campaign, campaign.bid_count) : null,
    }));
  });

  fastify.post('/api/advertisers/:id/campaigns', async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const input = campaignInput.parse(request.body);
    const advertiser = await store.getAdvertiser(deps.pool, id);
    if (!advertiser) throw notFound('Advertiser');

    const campaign = await withTransaction(deps.pool, async (client) => {
      const { deadline, secondsFromNow } = await store.resolveDeadline(client, input);
      if (secondsFromNow < MIN_WINDOW - 1) {
        throw invalid('deadline_too_soon', 'The bidding deadline must be at least one minute from now.');
      }
      if (secondsFromNow > MAX_WINDOW) throw invalid('deadline_too_far', 'The bidding deadline can be at most 60 days from now.');

      const created = await store.insertCampaign(client, id, input, deps.feeBps, deadline);
      // With a payment provider the campaign waits as 'unpaid' and is reserved when the money
      // arrives. Without one it opens here, and the reservation is written with it.
      return startCampaign(client, deps, request, created, input.closesInSeconds ?? null);
    });

    if (campaign.status !== 'open') {
      // Not open yet: the brand pays first. Ask the provider for the payment now, so the checkout
      // page has it. If the provider cannot be reached, the page asks again.
      const payment = await getPayment(deps.pool, campaign.id);
      if (payment) await ensureIntent(deps, payment);
      return reply.status(201).send(advertiserCampaignView(campaign));
    }

    // Book it now if the ledger is reachable. If not, the worker sends it on its next run.
    void dispatchOutbox(deps.pool, deps.ledger, 5)
      .then((result) => Promise.all(result.campaignIds.map((campaignId) => publish(deps.pool, { type: 'campaign.funded', campaignId }))))
      .catch((error: unknown) => request.log.warn({ err: error }, 'ledger not reachable, reservation stays queued'));

    return reply.status(201).send(advertiserCampaignView(campaign));
  });

  fastify.get('/api/advertisers/:id/campaigns/:campaignId', async (request) => {
    const { id, campaignId } = advertiserCampaignParams.parse(request.params);
    const campaign = await store.getCampaign(deps.pool, campaignId);
    if (!campaign || campaign.advertiser_id !== id) throw notFound('Campaign');

    const [bids, movements, creators] = await Promise.all([
      store.listCampaignBids(deps.pool, campaignId),
      store.listMoneyMovements(deps.pool, campaignId),
      store.listCreators(deps.pool),
    ]);
    const terms = toTerms(campaign);

    // While bidding is open, show what closing would do right now. It is the same function the
    // worker runs, so the projection and the final result cannot disagree about the rules.
    const projection =
      campaign.status === 'open'
        ? selectWinners(
            terms,
            bids.map((bid) => ({
              id: bid.id,
              amountMinor: bid.amount_minor,
              expectedViews: bid.expected_views,
              qualityFactor: bid.quality_factor,
              placedAt: bid.placed_at.toISOString(),
            })),
          )
        : null;
    const projected = new Map(projection?.outcomes.map((o) => [o.bidId, o]));

    const bidViews = bids.map((bid) => {
      const outcome = projected.get(bid.id);
      if (outcome) return advertiserBidView(bid, campaign, { status: outcome.status, rank: outcome.rank, lossReason: outcome.lossReason });
      if (bid.status === 'won' || bid.status === 'lost') {
        return advertiserBidView(bid, campaign, { status: bid.status, rank: bid.rank ?? 0, lossReason: bid.loss_reason });
      }
      return advertiserBidView(bid, campaign, null);
    });
    bidViews.sort((a, b) => (a.outcome?.rank ?? Number.MAX_SAFE_INTEGER) - (b.outcome?.rank ?? Number.MAX_SAFE_INTEGER));

    return {
      campaign: advertiserCampaignView(campaign),
      eligibleCreators: creators.filter((creator) => match(terms, toProfile(creator)).eligible).length,
      bids: bidViews,
      /** Final when the campaign is closed, a projection while it is open. */
      summary: projection ? summaryView(projection, bids.length) : closedSummary(campaign, bids.length, bids),
      moneyMovements: movements.map(moneyMovementView),
    };
  });
}
