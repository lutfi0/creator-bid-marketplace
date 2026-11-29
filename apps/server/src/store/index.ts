import { setConceptVector, type BidRow, type CampaignRow, type Client, type CreatorRow, type Queryable } from '@bidbrief/infra';
import type { AdvertiserInput, CampaignInput, CreatorInput } from '../schemas';

/** SQL lives here. No rules: those are in @bidbrief/domain. */

export type CampaignWithAdvertiser = CampaignRow & { advertiser_name: string };
export type BidWithCreator = BidRow & Pick<CreatorRow, 'handle' | 'display_name' | 'followers' | 'engagement_rate' | 'genres' | 'quality_score' | 'figures_source' | 'audience_share'>;

export interface AdvertiserRow {
  id: string;
  name: string;
  country: string;
  logo_url: string | null;
  about: string | null;
  created_at: Date;
}

const ADVERTISER_COLUMNS = 'id, name, country, logo_url, about, created_at';

export async function listAdvertisers(db: Queryable): Promise<AdvertiserRow[]> {
  return (await db.query<AdvertiserRow>(`SELECT ${ADVERTISER_COLUMNS} FROM advertisers ORDER BY name`)).rows;
}

export async function getAdvertiser(db: Queryable, id: string): Promise<AdvertiserRow | null> {
  return (await db.query<AdvertiserRow>(`SELECT ${ADVERTISER_COLUMNS} FROM advertisers WHERE id = $1`, [id])).rows[0] ?? null;
}

export async function insertAdvertiser(db: Queryable, input: AdvertiserInput): Promise<AdvertiserRow> {
  const { rows } = await db.query<AdvertiserRow>(
    `INSERT INTO advertisers (name, country, logo_url, about) VALUES ($1, $2, $3, $4) RETURNING ${ADVERTISER_COLUMNS}`,
    [input.name, input.country, input.logoUrl ?? null, input.about ?? null],
  );
  return rows[0] as AdvertiserRow;
}

/** A picture or text that is left out of the request stays as it is. Null removes it. */
export async function updateAdvertiser(db: Queryable, id: string, input: AdvertiserInput): Promise<AdvertiserRow | null> {
  const { rows } = await db.query<AdvertiserRow>(
    `UPDATE advertisers
        SET name = $2, country = $3,
            logo_url = CASE WHEN $4::boolean THEN $5 ELSE logo_url END,
            about = CASE WHEN $6::boolean THEN $7 ELSE about END
      WHERE id = $1 RETURNING ${ADVERTISER_COLUMNS}`,
    [id, input.name, input.country, input.logoUrl !== undefined, input.logoUrl ?? null, input.about !== undefined, input.about ?? null],
  );
  return rows[0] ?? null;
}

export interface BrandStatsRow {
  campaigns_run: number;
  campaigns_open: number;
  creators_paid: number;
  videos_delivered: number;
}

/** What a brand has done on the marketplace, in counts. No money: creators may read this. */
export async function brandStats(db: Queryable, advertiserId: string): Promise<BrandStatsRow> {
  const { rows } = await db.query<BrandStatsRow>(
    // Only what is public counts: a campaign that is not paid for yet does not exist for creators,
    // and a direct deal is between the brand and one creator.
    `SELECT (SELECT count(*)::int FROM campaigns
              WHERE advertiser_id = $1 AND status <> 'unpaid' AND visibility = 'public') AS campaigns_run,
            (SELECT count(*)::int FROM campaigns
              WHERE advertiser_id = $1 AND status = 'open' AND visibility = 'public' AND bidding_deadline > now()) AS campaigns_open,
            (SELECT count(*)::int FROM bids b JOIN campaigns c ON c.id = b.campaign_id
              WHERE c.advertiser_id = $1 AND c.visibility = 'public' AND b.status = 'won') AS creators_paid,
            (SELECT count(*)::int FROM bids b JOIN campaigns c ON c.id = b.campaign_id
              WHERE c.advertiser_id = $1 AND c.visibility = 'public' AND b.delivered_at IS NOT NULL) AS videos_delivered`,
    [advertiserId],
  );
  return rows[0] as BrandStatsRow;
}

export async function listCreators(db: Queryable): Promise<CreatorRow[]> {
  return (await db.query<CreatorRow>('SELECT * FROM creators ORDER BY display_name')).rows;
}

export async function getCreator(db: Queryable, id: string): Promise<CreatorRow | null> {
  return (await db.query<CreatorRow>('SELECT * FROM creators WHERE id = $1', [id])).rows[0] ?? null;
}

const CREATOR_COLUMNS = `handle, display_name, platform, genres, followers, engagement_rate, avg_views,
  audience_country, audience_share, display_currency`;

function creatorValues(input: CreatorInput): unknown[] {
  return [
    input.handle,
    input.displayName,
    input.platform,
    input.genres,
    input.followers,
    input.engagementRate,
    input.avgViews,
    input.audienceCountry,
    input.audienceShare,
    input.displayCurrency,
  ];
}

export async function insertCreator(db: Queryable, input: CreatorInput): Promise<CreatorRow> {
  const { rows } = await db.query<CreatorRow>(
    `INSERT INTO creators (${CREATOR_COLUMNS}, avatar_url, bio)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
    [...creatorValues(input), input.avatarUrl ?? null, input.bio ?? null],
  );
  const creator = rows[0] as CreatorRow;
  await setConceptVector(db, creator);
  return creator;
}

/** A picture or bio that is left out of the request stays as it is. Null removes it. */
export async function updateCreator(db: Queryable, id: string, input: CreatorInput): Promise<CreatorRow | null> {
  const { rows } = await db.query<CreatorRow>(
    `UPDATE creators
        SET (${CREATOR_COLUMNS}) = ($2, $3, $4, $5, $6, $7, $8, $9, $10, $11),
            avatar_url = CASE WHEN $12::boolean THEN $13 ELSE avatar_url END,
            bio = CASE WHEN $14::boolean THEN $15 ELSE bio END
      WHERE id = $1 RETURNING *`,
    [id, ...creatorValues(input), input.avatarUrl !== undefined, input.avatarUrl ?? null, input.bio !== undefined, input.bio ?? null],
  );
  const creator = rows[0] ?? null;
  if (creator) await setConceptVector(db, creator);
  return creator;
}

/** The deadline is computed and checked by the database clock, the same clock that closes it. */
export async function resolveDeadline(
  db: Queryable,
  input: Pick<CampaignInput, 'closesInSeconds' | 'biddingDeadline'>,
): Promise<{ deadline: Date; secondsFromNow: number }> {
  const { rows } = await db.query<{ deadline: Date; seconds: number }>(
    `SELECT d.deadline, extract(epoch FROM d.deadline - now())::float8 AS seconds
       FROM (SELECT CASE WHEN $1::int IS NOT NULL THEN now() + make_interval(secs => $1::int)
                         ELSE $2::timestamptz END AS deadline) AS d`,
    [input.closesInSeconds ?? null, input.biddingDeadline ?? null],
  );
  const row = rows[0] as { deadline: Date; seconds: number };
  return { deadline: row.deadline, secondsFromNow: row.seconds };
}

export async function insertCampaign(
  db: Queryable,
  advertiserId: string,
  input: CampaignInput,
  feeBps: number,
  deadline: Date,
): Promise<CampaignRow> {
  const { rows } = await db.query<CampaignRow>(
    `INSERT INTO campaigns (advertiser_id, title, brief, type, platform, market, genres, min_followers,
                            min_engagement_rate, currency, budget_minor, target_cpm_minor, max_cpm_minor,
                            min_creators, fee_bps, bidding_deadline)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     RETURNING *`,
    [
      advertiserId,
      input.title,
      input.brief,
      input.type,
      input.platform,
      input.market,
      input.genres,
      input.minFollowers,
      input.minEngagementRate,
      input.currency,
      input.budgetMinor,
      input.targetCpmMinor,
      input.maxCpmMinor,
      input.minCreators,
      feeBps,
      deadline,
    ],
  );
  return rows[0] as CampaignRow;
}

export async function listAdvertiserCampaigns(
  db: Queryable,
  advertiserId: string,
): Promise<(CampaignRow & { bid_count: number })[]> {
  const { rows } = await db.query<CampaignRow & { bid_count: number }>(
    `SELECT c.*, (SELECT count(*)::int FROM bids b WHERE b.campaign_id = c.id AND b.status <> 'withdrawn') AS bid_count
       FROM campaigns c
      WHERE c.advertiser_id = $1
      ORDER BY (c.status = 'open') DESC, c.bidding_deadline DESC`,
    [advertiserId],
  );
  return rows;
}

export async function getCampaign(db: Queryable, id: string): Promise<CampaignWithAdvertiser | null> {
  const { rows } = await db.query<CampaignWithAdvertiser>(
    `SELECT c.*, a.name AS advertiser_name FROM campaigns c JOIN advertisers a ON a.id = c.advertiser_id WHERE c.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Campaigns that still accept bids. */
export async function listOpenCampaigns(db: Queryable): Promise<CampaignWithAdvertiser[]> {
  const { rows } = await db.query<CampaignWithAdvertiser>(
    `SELECT c.*, a.name AS advertiser_name
       FROM campaigns c JOIN advertisers a ON a.id = c.advertiser_id
      WHERE c.status = 'open' AND c.bidding_deadline > now()`,
  );
  return rows;
}

export async function listCampaignBids(db: Queryable, campaignId: string): Promise<BidWithCreator[]> {
  const { rows } = await db.query<BidWithCreator>(
    `SELECT b.*, cr.handle, cr.display_name, cr.followers, cr.engagement_rate, cr.genres,
            cr.quality_score, cr.figures_source, cr.audience_share
       FROM bids b JOIN creators cr ON cr.id = b.creator_id
      WHERE b.campaign_id = $1 AND b.status <> 'withdrawn'
      ORDER BY b.rank NULLS LAST, b.placed_at`,
    [campaignId],
  );
  return rows;
}

export async function listCreatorBids(db: Queryable, creatorId: string): Promise<BidRow[]> {
  return (await db.query<BidRow>('SELECT * FROM bids WHERE creator_id = $1 ORDER BY placed_at DESC', [creatorId])).rows;
}

export async function getCampaignsByIds(db: Queryable, ids: string[]): Promise<CampaignWithAdvertiser[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<CampaignWithAdvertiser>(
    `SELECT c.*, a.name AS advertiser_name FROM campaigns c JOIN advertisers a ON a.id = c.advertiser_id
      WHERE c.id = ANY($1::uuid[])`,
    [ids],
  );
  return rows;
}

/** How many bids were decided per campaign. Tells a creator how much competition there was. */
export async function countDecidedBids(db: Queryable, campaignIds: string[]): Promise<Map<string, number>> {
  if (campaignIds.length === 0) return new Map();
  const { rows } = await db.query<{ campaign_id: string; decided: number }>(
    `SELECT campaign_id, count(*)::int AS decided FROM bids
      WHERE campaign_id = ANY($1::uuid[]) AND status IN ('won', 'lost') GROUP BY campaign_id`,
    [campaignIds],
  );
  return new Map(rows.map((row) => [row.campaign_id, row.decided]));
}

/**
 * Locks the campaign against a concurrent close and reports whether it still accepts bids.
 * The closing job takes FOR UPDATE on the same row, so the two cannot interleave.
 */
export async function lockCampaignForBidding(
  client: Client,
  campaignId: string,
): Promise<(CampaignRow & { accepting: boolean }) | null> {
  const { rows } = await client.query<CampaignRow & { accepting: boolean }>(
    `SELECT *, (status = 'open' AND bidding_deadline > now()) AS accepting FROM campaigns WHERE id = $1 FOR SHARE`,
    [campaignId],
  );
  return rows[0] ?? null;
}

export async function upsertBid(
  client: Client,
  bid: { campaignId: string; creatorId: string; amountMinor: number; expectedViews: number; qualityFactor: number; matchScore: number },
): Promise<BidRow> {
  // Changing a bid resets its time: the tie-break favours whoever committed to a price first.
  const { rows } = await client.query<BidRow>(
    `INSERT INTO bids (campaign_id, creator_id, amount_minor, expected_views, quality_factor, match_score)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (campaign_id, creator_id) DO UPDATE
        SET amount_minor = EXCLUDED.amount_minor, expected_views = EXCLUDED.expected_views,
            quality_factor = EXCLUDED.quality_factor, match_score = EXCLUDED.match_score,
            status = 'pending', placed_at = now()
     RETURNING *`,
    [bid.campaignId, bid.creatorId, bid.amountMinor, bid.expectedViews, bid.qualityFactor, bid.matchScore],
  );
  return rows[0] as BidRow;
}

export async function withdrawBid(client: Client, campaignId: string, creatorId: string): Promise<BidRow | null> {
  const { rows } = await client.query<BidRow>(
    `UPDATE bids SET status = 'withdrawn' WHERE campaign_id = $1 AND creator_id = $2 AND status = 'pending' RETURNING *`,
    [campaignId, creatorId],
  );
  return rows[0] ?? null;
}

/** Stores the link to the video a winning creator posted. Only a won bid can be delivered. */
export async function submitDelivery(client: Client, campaignId: string, creatorId: string, url: string): Promise<BidRow | null> {
  const { rows } = await client.query<BidRow>(
    `UPDATE bids SET delivery_url = $3, delivered_at = now()
      WHERE campaign_id = $1 AND creator_id = $2 AND status = 'won' RETURNING *`,
    [campaignId, creatorId, url],
  );
  return rows[0] ?? null;
}

export async function getBid(db: Queryable, campaignId: string, creatorId: string): Promise<BidRow | null> {
  const { rows } = await db.query<BidRow>('SELECT * FROM bids WHERE campaign_id = $1 AND creator_id = $2', [campaignId, creatorId]);
  return rows[0] ?? null;
}

export interface AdvertiserActivityRow {
  kind: 'campaign_closed' | 'offers_received' | 'closing_soon' | 'video_delivered' | 'video_uploaded';
  at: Date;
  /** Set on the two kinds that are about one creator's delivery. */
  bid_id: string | null;
  campaign_id: string;
  title: string;
  currency: string;
  count: number | null;
  winners: number | null;
  spent_minor: number | null;
  handle: string | null;
  url: string | null;
  deadline: Date;
}

/** What happened recently on an advertiser's campaigns, newest first. */
export async function listAdvertiserActivity(db: Queryable, advertiserId: string): Promise<AdvertiserActivityRow[]> {
  const { rows } = await db.query<AdvertiserActivityRow>(
    `SELECT * FROM (
       SELECT 'campaign_closed' AS kind, c.closed_at AS at, NULL::uuid AS bid_id, c.id AS campaign_id, c.title, c.currency,
              (SELECT count(*)::int FROM bids b WHERE b.campaign_id = c.id AND b.status IN ('won', 'lost')) AS count,
              c.winners, c.spent_minor, NULL::text AS handle, NULL::text AS url, c.bidding_deadline AS deadline
         FROM campaigns c WHERE c.advertiser_id = $1 AND c.status = 'closed'
       UNION ALL
       SELECT 'offers_received', max(b.placed_at), NULL, c.id, c.title, c.currency, count(*)::int, NULL, NULL, NULL, NULL, c.bidding_deadline
         FROM campaigns c JOIN bids b ON b.campaign_id = c.id AND b.status = 'pending'
        WHERE c.advertiser_id = $1 AND c.status = 'open' GROUP BY c.id
       UNION ALL
       SELECT 'closing_soon', c.bidding_deadline - interval '24 hours', NULL, c.id, c.title, c.currency, NULL, NULL, NULL, NULL, NULL, c.bidding_deadline
         FROM campaigns c
        WHERE c.advertiser_id = $1 AND c.status = 'open' AND c.bidding_deadline BETWEEN now() AND now() + interval '24 hours'
       UNION ALL
       SELECT 'video_delivered', b.delivered_at, b.id, c.id, c.title, c.currency, NULL, NULL, NULL, cr.handle, b.delivery_url, c.bidding_deadline
         FROM campaigns c JOIN bids b ON b.campaign_id = c.id JOIN creators cr ON cr.id = b.creator_id
        WHERE c.advertiser_id = $1 AND b.delivered_at IS NOT NULL
       UNION ALL
       -- A raw cut waiting for this brand's review. The count column carries the version.
       SELECT 'video_uploaded', b.last_upload_at, b.id, c.id, c.title, c.currency, b.delivery_version, NULL, NULL, cr.handle, NULL, c.bidding_deadline
         FROM campaigns c JOIN bids b ON b.campaign_id = c.id JOIN creators cr ON cr.id = b.creator_id
        WHERE c.advertiser_id = $1 AND b.delivery_stage = 'in_review'
     ) AS activity
     ORDER BY at DESC LIMIT 20`,
    [advertiserId],
  );
  return rows;
}

export async function listMoneyMovements(db: Queryable, campaignId: string) {
  const { rows } = await db.query<{
    kind: 'reserve' | 'settle';
    status: 'pending' | 'posted';
    payload: { postings: { amount: number; source: string; destination: string }[] };
    created_at: Date;
    posted_at: Date | null;
    ledger_tx_id: number | null;
    last_error: string | null;
  }>(
    `SELECT kind, status, payload, created_at, posted_at, ledger_tx_id, last_error
       FROM ledger_outbox WHERE campaign_id = $1 AND kind IN ('reserve', 'settle') ORDER BY created_at, id`,
    [campaignId],
  );
  return rows;
}

export async function systemStatus(db: Queryable) {
  const { rows } = await db.query<{
    now: Date;
    last_started: Date | null;
    last_finished: Date | null;
    last_error: string | null;
    last_closed: number | null;
    pending_ledger: number;
    due_campaigns: number;
  }>(
    `SELECT now() AS now,
            j.started_at AS last_started, j.finished_at AS last_finished, j.error AS last_error,
            j.campaigns_closed AS last_closed,
            (SELECT count(*)::int FROM ledger_outbox WHERE status = 'pending') AS pending_ledger,
            (SELECT count(*)::int FROM campaigns WHERE status = 'open' AND bidding_deadline <= now()) AS due_campaigns
       FROM (SELECT 1) AS one
       LEFT JOIN LATERAL (SELECT * FROM job_runs ORDER BY started_at DESC LIMIT 1) AS j ON true`,
  );
  return rows[0];
}
