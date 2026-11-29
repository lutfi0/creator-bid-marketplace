import {
  benchmarkCpmMinor,
  CAMPAIGN_TYPES,
  convertMinor,
  CURRENCIES,
  FOLLOWER_TIERS,
  GENRES,
  MARKETS,
  MIN_BID_MINOR,
  PLATFORMS,
  SCORE_WEIGHTS,
  SUGGESTED_RANGE_SPREAD,
  tierMedianEngagement,
} from '@bidbrief/domain';
import { measureCreator } from '@bidbrief/infra';
import type { FastifyInstance } from 'fastify';
import type { Deps } from '../app';
import { notFound } from '../errors';
import { advertiserInput, creatorInput, idParam } from '../schemas';
import { recordSnapshot } from '@bidbrief/infra';
import * as store from '../store';
import { advertiserView, brandView, creatorView } from '../views';

/** Who exists, and the reference data the forms need. There is no sign-in: the visitor picks who to act as. */
export function registerDirectoryRoutes(fastify: FastifyInstance, deps: Deps): void {
  fastify.get('/api/meta', async () => ({
    platforms: PLATFORMS,
    markets: MARKETS,
    currencies: CURRENCIES,
    campaignTypes: CAMPAIGN_TYPES,
    genres: GENRES,
    feeBps: deps.feeBps,
    minBidMinor: MIN_BID_MINOR,
    suggestedRangeSpread: SUGGESTED_RANGE_SPREAD,
    scoreWeights: SCORE_WEIGHTS,
    usdPerEur: convertMinor(1_000_000, 'EUR', 'USD') / 1_000_000,
    benchmarkCpm: PLATFORMS.flatMap((platform) =>
      MARKETS.flatMap((market) =>
        CURRENCIES.map((currency) => ({ platform, market, currency, cpmMinor: benchmarkCpmMinor(platform, market, currency) })),
      ),
    ),
    engagementMedians: PLATFORMS.flatMap((platform) =>
      FOLLOWER_TIERS.map((tier) => ({ platform, tier: tier.id, label: tier.label, minFollowers: tier.min, median: tierMedianEngagement(platform, tier.min) })),
    ),
  }));

  fastify.get('/api/identities', async () => {
    const [advertisers, creators] = await Promise.all([store.listAdvertisers(deps.pool), store.listCreators(deps.pool)]);
    return { advertisers: advertisers.map(advertiserView), creators: creators.map(creatorView) };
  });

  fastify.post('/api/advertisers', async (request, reply) => {
    const advertiser = await store.insertAdvertiser(deps.pool, advertiserInput.parse(request.body));
    return reply.status(201).send(advertiserView(advertiser));
  });

  fastify.get('/api/advertisers/:id', async (request) => {
    const advertiser = await store.getAdvertiser(deps.pool, idParam.parse(request.params).id);
    if (!advertiser) throw notFound('Advertiser');
    return advertiserView(advertiser);
  });

  fastify.put('/api/advertisers/:id', async (request) => {
    const advertiser = await store.updateAdvertiser(deps.pool, idParam.parse(request.params).id, advertiserInput.parse(request.body));
    if (!advertiser) throw notFound('Advertiser');
    return advertiserView(advertiser);
  });

  /** A brand as a creator may see it. Counts only: nothing about budgets or spend. */
  fastify.get('/api/brands/:id', async (request) => {
    const { id } = idParam.parse(request.params);
    const advertiser = await store.getAdvertiser(deps.pool, id);
    if (!advertiser) throw notFound('Brand');
    return brandView(advertiser, await store.brandStats(deps.pool, id));
  });

  fastify.post('/api/creators', async (request, reply) => {
    const creator = await store.insertCreator(deps.pool, creatorInput.parse(request.body));
    // The first point of the creator's history: growth is read from these dated figures.
    await recordSnapshot(deps.pool, creator);
    return reply.status(201).send(creatorView(creator));
  });

  fastify.get('/api/creators/:id', async (request) => {
    const creator = await store.getCreator(deps.pool, idParam.parse(request.params).id);
    if (!creator) throw notFound('Creator');
    return creatorView(creator);
  });

  fastify.put('/api/creators/:id', async (request) => {
    const { id } = idParam.parse(request.params);
    const input = creatorInput.parse(request.body);
    const current = await store.getCreator(deps.pool, id);
    if (!current) throw notFound('Creator');
    // Views and engagement that were measured from posts are not the creator's to type over.
    if (current.figures_source === 'measured') {
      input.avgViews = current.avg_views;
      input.engagementRate = current.engagement_rate;
    }
    const creator = await store.updateCreator(deps.pool, id, input);
    if (!creator) throw notFound('Creator');
    // The follower count may have changed, and with it what the posts say about reach.
    const measured = await measureCreator(deps.pool, creator, new Date());
    await recordSnapshot(deps.pool, measured.creator);
    return creatorView(measured.creator);
  });

  fastify.get('/api/system', async () => {
    const status = await store.systemStatus(deps.pool);
    return {
      serverTime: status?.now,
      closingJob: {
        lastStartedAt: status?.last_started ?? null,
        lastFinishedAt: status?.last_finished ?? null,
        lastError: status?.last_error ?? null,
        lastClosed: status?.last_closed ?? null,
      },
      campaignsWaitingToClose: status?.due_campaigns ?? 0,
      ledgerPostingsPending: status?.pending_ledger ?? 0,
    };
  });
}
