import { evaluateBid, match, deliveryStage, isVideoLink, convertMinor, type Currency } from '@bidbrief/domain';
import { publish, toProfile, toTerms, withTransaction } from '@bidbrief/infra';
import type { FastifyInstance } from 'fastify';
import type { Deps } from '../app';
import { conflict, invalid, notFound } from '../errors';
import { bidInput, creatorCampaignParams, deliveryInput, idParam } from '../schemas';
import { creatorDirectActivity } from '../services/direct-activity';
import * as store from '../store';
import { creatorCampaignView, ownBidView } from '../views';
import { submitDeliveryLink } from './delivery';

export function registerCreatorRoutes(fastify: FastifyInstance, deps: Deps): void {
  /** Open campaigns the creator qualifies for, best match first. */
  fastify.get('/api/creators/:id/campaigns', async (request) => {
    const { id } = idParam.parse(request.params);
    const creator = await store.getCreator(deps.pool, id);
    if (!creator) throw notFound('Creator');

    const [campaigns, bids] = await Promise.all([store.listOpenCampaigns(deps.pool), store.listCreatorBids(deps.pool, id)]);
    const bidByCampaign = new Map(bids.map((bid) => [bid.campaign_id, bid]));
    const profile = toProfile(creator);
    const inEuros = (entry: { campaign: { currency: Currency }; match: { quote: { suggestedMinor: number } } }) =>
      convertMinor(entry.match.quote.suggestedMinor, entry.campaign.currency, 'EUR');

    return campaigns
      .map((campaign) => ({ campaign, match: match(toTerms(campaign), profile) }))
      .filter((entry) => entry.match.eligible)
      .sort(
        (a, b) =>
          b.match.score - a.match.score ||
          // Scores often tie, because a creator's audience and engagement are the same for every
          // campaign. Then the better paid one comes first, then the one that closes sooner.
          inEuros(b) - inEuros(a) ||
          a.campaign.bidding_deadline.getTime() - b.campaign.bidding_deadline.getTime() ||
          a.campaign.id.localeCompare(b.campaign.id),
      )
      .map((entry) => {
        const bid = bidByCampaign.get(entry.campaign.id);
        return creatorCampaignView(entry.campaign, entry.match, bid && bid.status !== 'withdrawn' ? bid : null);
      });
  });

  /**
   * One campaign as this creator sees it: open or closed. A campaign the creator neither
   * qualifies for nor has bid on is reported as not found, so ids cannot be used to browse.
   */
  fastify.get('/api/creators/:id/campaigns/:campaignId', async (request) => {
    const { id, campaignId } = creatorCampaignParams.parse(request.params);
    const [creator, campaign, bid] = await Promise.all([
      store.getCreator(deps.pool, id),
      store.getCampaign(deps.pool, campaignId),
      store.getBid(deps.pool, campaignId, id),
    ]);
    if (!creator) throw notFound('Creator');
    // A campaign that is not paid for yet does not exist for creators.
    if (!campaign || campaign.status === 'unpaid') throw notFound('Campaign');
    const result = match(toTerms(campaign), toProfile(creator));
    const ownBid = bid && bid.status !== 'withdrawn' ? bid : null;
    // The campaign behind a direct offer is private: only the creator it was agreed with may read it.
    if ((campaign.visibility === 'private' || !result.eligible) && !ownBid) throw notFound('Campaign');
    const decided = ownBid && campaign.status === 'closed' ? await store.countDecidedBids(deps.pool, [campaignId]) : null;
    return creatorCampaignView(campaign, result, ownBid, decided?.get(campaignId) ?? null);
  });

  /** What needs the creator's attention and what happened recently, newest first. */
  fastify.get('/api/creators/:id/activity', async (request) => {
    const { id } = idParam.parse(request.params);
    const creator = await store.getCreator(deps.pool, id);
    if (!creator) throw notFound('Creator');

    const [open, bids] = await Promise.all([store.listOpenCampaigns(deps.pool), store.listCreatorBids(deps.pool, id)]);
    const live = bids.filter((bid) => bid.status !== 'withdrawn');
    const campaigns = await store.getCampaignsByIds(deps.pool, live.map((bid) => bid.campaign_id));
    const campaignById = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
    const bidCampaigns = new Set(live.map((bid) => bid.campaign_id));
    const profile = toProfile(creator);
    const now = Date.now();
    const day = 86_400_000;

    const items: { at: Date; [key: string]: unknown }[] = [];
    for (const bid of live) {
      const campaign = campaignById.get(bid.campaign_id);
      if (!campaign) continue;
      const base = {
        campaignId: campaign.id,
        title: campaign.title,
        advertiserId: campaign.advertiser_id,
        advertiserName: campaign.advertiser_name,
        currency: campaign.currency,
      };
      if (bid.status === 'won' && bid.decided_at) {
        items.push({
          ...base,
          kind: 'won',
          // An accepted offer moves up the list each time its delivery moves.
          at: bid.delivery_updated_at ?? bid.decided_at,
          amountMinor: bid.amount_minor,
          delivered: bid.delivered_at !== null,
          stage: deliveryStage(bid.delivery_stage),
        });
      } else if (bid.status === 'lost' && bid.decided_at) {
        items.push({ ...base, kind: 'not_selected', at: bid.decided_at, amountMinor: bid.amount_minor, lossReason: bid.loss_reason });
      } else if (bid.status === 'pending' && campaign.status === 'open' && campaign.bidding_deadline.getTime() - now < day) {
        items.push({
          ...base,
          kind: 'closing_soon',
          at: new Date(campaign.bidding_deadline.getTime() - day),
          deadline: campaign.bidding_deadline,
          amountMinor: bid.amount_minor,
        });
      }
    }
    for (const campaign of open) {
      if (bidCampaigns.has(campaign.id) || now - campaign.created_at.getTime() > 7 * day) continue;
      const result = match(toTerms(campaign), profile);
      if (!result.eligible) continue;
      items.push({
        kind: 'new_match',
        at: campaign.created_at,
        campaignId: campaign.id,
        title: campaign.title,
        advertiserId: campaign.advertiser_id,
        advertiserName: campaign.advertiser_name,
        currency: campaign.currency,
        score: result.score,
        deadline: campaign.bidding_deadline,
        rangeLowMinor: result.quote.rangeLowMinor,
        rangeHighMinor: result.quote.rangeHighMinor,
      });
    }
    items.push(...(await creatorDirectActivity(deps.pool, id)));
    items.sort((a, b) => b.at.getTime() - a.at.getTime());
    // New matches get their own limit, so many of them cannot push out a delivery that is waiting.
    const matches = items.filter((item) => item['kind'] === 'new_match').slice(0, 40);
    const own = items.filter((item) => item['kind'] !== 'new_match').slice(0, 40);
    return [...own, ...matches].sort((a, b) => b.at.getTime() - a.at.getTime());
  });

  /** Every bid the creator has placed, with its campaign and, once decided, the outcome. */
  fastify.get('/api/creators/:id/bids', async (request) => {
    const { id } = idParam.parse(request.params);
    const creator = await store.getCreator(deps.pool, id);
    if (!creator) throw notFound('Creator');

    const bids = (await store.listCreatorBids(deps.pool, id)).filter((bid) => bid.status !== 'withdrawn');
    const campaignIds = bids.map((bid) => bid.campaign_id);
    const [campaigns, decided] = await Promise.all([
      store.getCampaignsByIds(deps.pool, campaignIds),
      store.countDecidedBids(deps.pool, campaignIds),
    ]);
    const campaignById = new Map(campaigns.map((campaign) => [campaign.id, campaign]));

    return bids.flatMap((bid) => {
      const campaign = campaignById.get(bid.campaign_id);
      if (!campaign) return [];
      return [
        {
          campaign: {
            id: campaign.id,
            advertiserId: campaign.advertiser_id,
            advertiserName: campaign.advertiser_name,
            title: campaign.title,
            type: campaign.type,
            platform: campaign.platform,
            market: campaign.market,
            currency: campaign.currency,
            targetCpmMinor: campaign.target_cpm_minor,
            biddingDeadline: campaign.bidding_deadline,
            status: campaign.status,
            closedAt: campaign.closed_at,
          },
          score: bid.match_score,
          bid: ownBidView(bid, campaign, decided.get(campaign.id) ?? null),
        },
      ];
    });
  });

  /** Places a bid, or replaces the creator's existing bid on the campaign. */
  fastify.put('/api/creators/:id/bids/:campaignId', async (request) => {
    const { id, campaignId } = creatorCampaignParams.parse(request.params);
    const { amountMinor } = bidInput.parse(request.body);

    return withTransaction(deps.pool, async (client) => {
      const creator = await store.getCreator(client, id);
      if (!creator) throw notFound('Creator');
      const campaign = await store.lockCampaignForBidding(client, campaignId);
      // Unpaid campaigns and private deals do not exist for a creator who is not part of them, and
      // the answer must not give away that the id belongs to something.
      if (!campaign || campaign.status === 'unpaid' || campaign.visibility === 'private') throw notFound('Campaign');
      if (!campaign.accepting) throw conflict('bidding_closed', 'Bidding on this campaign has closed.');

      const terms = toTerms(campaign);
      const result = match(terms, toProfile(creator));
      if (!result.eligible) {
        throw invalid('not_eligible', 'Your profile does not meet this campaign\'s requirements.', { failed: result.failed });
      }
      const evaluation = evaluateBid(terms, result.quote, amountMinor);
      if (!evaluation.acceptable) {
        throw invalid('bid_not_acceptable', 'This bid cannot win, so it was not placed.', {
          verdict: evaluation.verdict,
          ceilingMinor: result.quote.ceilingMinor,
        });
      }

      const bid = await store.upsertBid(client, {
        campaignId,
        creatorId: id,
        amountMinor,
        expectedViews: result.quote.expectedViews,
        qualityFactor: result.quote.qualityFactor,
        matchScore: result.score,
      });
      await publish(client, { type: 'bid.changed', campaignId });

      const advertiser = await store.getAdvertiser(client, campaign.advertiser_id);
      return creatorCampaignView({ ...campaign, advertiser_name: advertiser?.name ?? '' }, result, bid);
    });
  });

  /**
   * An accepted creator sends the link to the posted video. Possible once the brand has approved
   * the uploaded cut (see routes/delivery.ts). It completes the delivery and releases the payout.
   */
  fastify.put('/api/creators/:id/bids/:campaignId/delivery', async (request) => {
    const { id, campaignId } = creatorCampaignParams.parse(request.params);
    const { url } = deliveryInput.parse(request.body);

    return withTransaction(deps.pool, async (client) => {
      const campaign = await store.getCampaign(client, campaignId);
      if (!campaign) throw notFound('Campaign');
      const host = new URL(url).hostname.toLowerCase();
      const expected = campaign.platform === 'tiktok' ? 'tiktok.com' : 'instagram.com';
      if (host !== expected && !host.endsWith('.' + expected)) {
        throw invalid('wrong_platform_link', 'This campaign needs a link from ' + expected + '.');
      }
      if (!isVideoLink(campaign.platform, url)) {
        const example = campaign.platform === 'tiktok' ? 'https://www.tiktok.com/@you/video/1234567890' : 'https://www.instagram.com/reel/abc123/';
        throw invalid('not_a_video_link', `Paste the link to the video itself, for example ${example}.`);
      }
      await submitDeliveryLink(client, campaignId, id, url);
      const bid = await store.getBid(client, campaignId, id);
      if (!bid) throw notFound('Bid');
      await publish(client, { type: 'delivery.submitted', campaignId });
      const decided = await store.countDecidedBids(client, [campaignId]);
      return ownBidView(bid, campaign, decided.get(campaignId) ?? null);
    });
  });

  fastify.delete('/api/creators/:id/bids/:campaignId', async (request, reply) => {
    const { id, campaignId } = creatorCampaignParams.parse(request.params);

    await withTransaction(deps.pool, async (client) => {
      const campaign = await store.lockCampaignForBidding(client, campaignId);
      // Unpaid campaigns and private deals do not exist for a creator who is not part of them, and
      // the answer must not give away that the id belongs to something.
      if (!campaign || campaign.status === 'unpaid' || campaign.visibility === 'private') throw notFound('Campaign');
      if (!campaign.accepting) throw conflict('bidding_closed', 'Bidding has closed, so the bid can no longer be withdrawn.');
      const bid = await store.withdrawBid(client, campaignId, id);
      if (!bid) throw notFound('Bid');
      await publish(client, { type: 'bid.changed', campaignId });
    });
    return reply.status(204).send();
  });
}
