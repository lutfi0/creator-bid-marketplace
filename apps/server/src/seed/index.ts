import { evaluateBid, match, wholeUnits } from '@bidbrief/domain';
import {
  enqueue,
  recordClose,
  reserveTransaction,
  toProfile,
  toTerms,
  withTransaction,
  type BidRow,
  type CampaignRow,
  type Client,
  type CreatorRow,
  type Pool,
} from '@bidbrief/infra';
import { seedDeliveryHistory } from './delivery';
import { seedPayments } from './payments';
import { seedInsights } from './insights';
import { seedDirect } from './direct';
import { BRANDS, CAMPAIGNS, CREATORS, DAY, HOUR, photoFileName, type CampaignSeed } from './data';

/**
 * Adds the demo data in `seed/data.ts`.
 *
 * Nothing is written blindly. Every seeded offer goes through the same matching and pricing rules
 * as an offer placed in the app and is skipped if the rules would refuse it. Campaigns that ended
 * in the past are closed here with `recordClose`, the function the worker uses, with the date of
 * the close moved back. Two campaigns are left for the worker on purpose: one that is already due
 * when the stack starts and one that ends a few minutes later.
 *
 * The result is the same on every run: where a choice is needed (who offers, how much, when), it
 * comes from a small random number generator seeded with the campaign's title.
 */

export interface SeedSummary {
  advertisers: number;
  creators: number;
  campaigns: number;
  bids: number;
  /** Campaigns closed while seeding, with their date in the past. */
  closed: number;
  /** Videos marked as delivered on those campaigns. */
  deliveries: number;
}

/** After a deadline, the scheduled job needs a moment to get to the campaign. */
const CLOSE_DELAY_MS = 20_000;

export async function seedDemoData(pool: Pool, feeBps: number): Promise<SeedSummary | null> {
  return withTransaction(pool, async (client) => {
    // Two setup processes starting together must not both seed.
    await client.query('LOCK TABLE advertisers IN EXCLUSIVE MODE');
    const existing = await client.query<{ n: number }>('SELECT count(*)::int AS n FROM advertisers');
    if ((existing.rows[0]?.n ?? 0) > 0) return null;

    // One "now" for the whole data set, taken from the database like every other time in the app.
    const clock = await client.query<{ now: Date }>('SELECT now() AS now');
    const now = (clock.rows[0] as { now: Date }).now.getTime();
    const ago = (seconds: number): Date => new Date(now - seconds * 1000);

    const advertiserId = new Map<string, string>();
    for (const brand of BRANDS) {
      const { rows } = await client.query<{ id: string }>(
        'INSERT INTO advertisers (name, country, logo_url, about, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [brand.name, brand.country, brand.logo ? `/img/brands/${brand.slug}.png` : null, brand.about, ago(brand.joinedDaysAgo * DAY)],
      );
      advertiserId.set(brand.name, rows[0]?.id as string);
    }

    const creators: CreatorRow[] = [];
    for (const [index, seed] of CREATORS.entries()) {
      const { rows } = await client.query<CreatorRow>(
        `INSERT INTO creators (handle, display_name, platform, genres, followers, engagement_rate, avg_views,
                               audience_country, audience_share, display_currency, avatar_url, bio, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
        [
          seed.handle,
          seed.name,
          seed.platform,
          seed.genres,
          seed.followers,
          seed.engagementRate,
          seed.avgViews,
          seed.audienceCountry,
          seed.audienceShare,
          seed.displayCurrency,
          seed.photo ? `/img/creators/${photoFileName(seed.handle)}` : null,
          seed.bio,
          // Everyone joined before the oldest campaign, a day or so apart.
          ago((70 + ((index * 37) % 50)) * DAY + ((index * 7) % 24) * HOUR),
        ],
      );
      creators.push(rows[0] as CreatorRow);
    }
    // Posts first: the offers below are priced from figures measured from them.
    await seedInsights(client, creators, now);
    const creatorByHandle = new Map(creators.map((creator) => [creator.handle, creator]));

    const summary: SeedSummary = { advertisers: BRANDS.length, creators: CREATORS.length, campaigns: CAMPAIGNS.length, bids: 0, closed: 0, deliveries: 0 };

    for (const seed of CAMPAIGNS) {
      const owner = advertiserId.get(seed.brand);
      if (!owner) throw new Error(`Seed campaign "${seed.title}" names an unknown brand: ${seed.brand}`);
      const random = generator(seed.title);

      const createdAt = ago(seed.openedDaysAgo * DAY + Math.floor(random() * 8 * HOUR));
      const deadline = new Date(now + seed.closesIn * 1000);
      const { rows } = await client.query<CampaignRow>(
        `INSERT INTO campaigns (advertiser_id, title, brief, type, platform, market, genres, min_followers,
                                min_engagement_rate, currency, budget_minor, target_cpm_minor, max_cpm_minor,
                                min_creators, fee_bps, bidding_deadline, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING *`,
        [
          owner,
          seed.title,
          seed.brief,
          seed.type,
          seed.platform,
          seed.market,
          seed.genres,
          seed.minFollowers,
          seed.minEngagementRate,
          seed.currency,
          seed.budgetMinor,
          seed.targetCpmMinor,
          seed.maxCpmMinor,
          seed.minCreators,
          feeBps,
          deadline,
          createdAt,
        ],
      );
      const campaign = rows[0] as CampaignRow;
      await enqueue(
        client,
        campaign.id,
        'reserve',
        reserveTransaction({ id: campaign.id, advertiserId: owner, currency: campaign.currency, budgetMinor: campaign.budget_minor }),
      );
      // The ledger is sent to in the order things happened, so a reservation goes before its settlement.
      await backdateOutbox(client, campaign.id, 'reserve', createdAt);

      // Offers come in between the day the campaign opened and its deadline, or now if it is still open.
      const windowStart = createdAt.getTime();
      const windowEnd = Math.min(deadline.getTime(), now) - 60_000;
      const placed = await placeOffers(client, campaign, seed, creators, creatorByHandle, random, windowStart, windowEnd);
      summary.bids += placed;

      if (seed.closesIn < 0 && !seed.leaveForWorker) {
        const closedAt = new Date(deadline.getTime() + CLOSE_DELAY_MS);
        const { rows: pending } = await client.query<BidRow>(`SELECT * FROM bids WHERE campaign_id = $1 AND status = 'pending' FOR UPDATE`, [
          campaign.id,
        ]);
        await recordClose(client, campaign, pending, closedAt);
        await backdateOutbox(client, campaign.id, 'settle', closedAt);
        summary.closed += 1;
        summary.deliveries += await deliverVideos(client, campaign, creators, random, closedAt, now);
      }
    }

    summary.deliveries = (await seedDeliveryHistory(client, now)).completed;
    await seedPayments(client);
    await seedDirect(client, feeBps, now);
    return summary;
  });
}

/** Places the offers a campaign's seed asks for and returns how many the rules accepted. */
async function placeOffers(
  client: Client,
  campaign: CampaignRow,
  seed: CampaignSeed,
  creators: CreatorRow[],
  creatorByHandle: Map<string, CreatorRow>,
  random: () => number,
  windowStart: number,
  windowEnd: number,
): Promise<number> {
  const terms = toTerms(campaign);
  const span = Math.max(0, windowEnd - windowStart);

  const wanted: { creator: CreatorRow; factor: number; placedAt: Date }[] = [];
  const named = new Set<string>(seed.skip ?? []);

  // Named offers first and in the order written, a little apart, so an exact tie breaks the same way every time.
  for (const [index, [handle, factor]] of (seed.bids ?? []).entries()) {
    named.add(handle);
    const creator = creatorByHandle.get(handle);
    if (!creator) throw new Error(`Seed campaign "${seed.title}" names an unknown creator: ${handle}`);
    wanted.push({ creator, factor, placedAt: new Date(windowStart + Math.min(span, (index + 1) * 2 * HOUR * 1000)) });
  }

  const others = shuffle(
    creators.filter((creator) => !named.has(creator.handle) && match(terms, toProfile(creator)).eligible),
    random,
  ).slice(0, seed.offers);
  for (const creator of others) {
    wanted.push({ creator, factor: 0.85 + random() * 0.35, placedAt: new Date(windowStart + Math.floor(random() * span)) });
  }

  let placed = 0;
  for (const { creator, factor, placedAt } of wanted) {
    const result = match(terms, toProfile(creator));
    // Round to whole currency units, like a person would type.
    const amountMinor = wholeUnits(Math.min(result.quote.suggestedMinor * factor, result.quote.ceilingMinor));
    if (!result.eligible || !evaluateBid(terms, result.quote, amountMinor).acceptable) continue;
    await client.query(
      `INSERT INTO bids (campaign_id, creator_id, amount_minor, expected_views, quality_factor, match_score, placed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [campaign.id, creator.id, amountMinor, result.quote.expectedViews, result.quote.qualityFactor, result.score, placedAt],
    );
    placed += 1;
  }
  return placed;
}

/**
 * Winners of a past campaign post their video one to five days after the close. A video that would
 * only be due after today is left open, so recent wins still wait for their link.
 */
async function deliverVideos(
  client: Client,
  campaign: CampaignRow,
  creators: CreatorRow[],
  random: () => number,
  closedAt: Date,
  now: number,
): Promise<number> {
  const handleById = new Map(creators.map((creator) => [creator.id, creator.handle]));
  const { rows: winners } = await client.query<{ id: string; creator_id: string }>(
    `SELECT id, creator_id FROM bids WHERE campaign_id = $1 AND status = 'won' ORDER BY rank`,
    [campaign.id],
  );
  let delivered = 0;
  for (const winner of winners) {
    const deliveredAt = closedAt.getTime() + Math.floor((1 + random() * 4) * DAY * 1000);
    const code = Math.floor(random() * 1e9);
    if (deliveredAt >= now) continue;
    const handle = handleById.get(winner.creator_id) ?? 'creator';
    const url =
      campaign.platform === 'tiktok'
        ? `https://www.tiktok.com/@${handle}/video/74${String(code).padStart(9, '0')}${String(delivered + 10_000_000)}`
        : `https://www.instagram.com/reel/C${code.toString(36).toUpperCase().padStart(6, 'A')}x${(delivered + 11).toString(36)}Q/`;
    // The steps before the link (upload, review, approval) are added afterwards by seed-delivery.ts.
    await client.query(
      `UPDATE bids SET delivery_url = $2, delivered_at = $3, delivery_stage = 'completed', payout_released_at = $3 WHERE id = $1`,
      [winner.id, url, new Date(deliveredAt)],
    );
    delivered += 1;
  }
  return delivered;
}

async function backdateOutbox(client: Client, campaignId: string, kind: 'reserve' | 'settle', at: Date): Promise<void> {
  await client.query('UPDATE ledger_outbox SET created_at = $3 WHERE campaign_id = $1 AND kind = $2', [campaignId, kind, at]);
}

/** A small deterministic random number generator (mulberry32), seeded from a text. */
function generator(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j] as T, list[i] as T];
  }
  return list;
}
