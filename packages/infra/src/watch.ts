import { trend, type Genre, type Market, type Platform, type Trend, type TrendPoint } from '@bidbrief/domain';
import type { Pool, Queryable } from './db';
import { publish } from './events';

/**
 * What the server and the scheduled job share about following creators over time: the dated
 * snapshots, the reports written from them, and the expiry of direct offers.
 *
 * Nothing here decides what "rising" means. That rule is `trend` in @bidbrief/domain.
 */

/* ---------- Snapshots ---------- */

/** Stores today's figures of one creator. A second call on the same day replaces the first. */
export async function recordSnapshot(
  db: Queryable,
  creator: { id: string; followers: number; avg_views: number; engagement_rate: number },
): Promise<void> {
  await db.query(
    `INSERT INTO creator_snapshots (creator_id, taken_on, followers, avg_views, engagement_rate)
     VALUES ($1, current_date, $2, $3, $4)
     ON CONFLICT (creator_id, taken_on) DO UPDATE
        SET followers = EXCLUDED.followers, avg_views = EXCLUDED.avg_views, engagement_rate = EXCLUDED.engagement_rate`,
    [creator.id, creator.followers, creator.avg_views, creator.engagement_rate],
  );
}

/**
 * Stores today's figures of every creator who has none for today yet. Returns how many were added.
 * Run once a day by the scheduled job; running it again on the same day adds nothing.
 */
export async function snapshotAllCreators(db: Queryable): Promise<number> {
  const result = await db.query(
    `INSERT INTO creator_snapshots (creator_id, taken_on, followers, avg_views, engagement_rate)
     SELECT id, current_date, followers, avg_views, engagement_rate FROM creators
     ON CONFLICT (creator_id, taken_on) DO NOTHING`,
  );
  return result.rowCount ?? 0;
}

/** The dated history of the given creators, oldest first. With no ids: of everyone. */
export async function loadHistory(db: Queryable, creatorIds?: readonly string[]): Promise<Map<string, TrendPoint[]>> {
  const { rows } = await db.query<{ creator_id: string; date: string; followers: number; avg_views: number; engagement_rate: number }>(
    `SELECT creator_id, to_char(taken_on, 'YYYY-MM-DD') AS date, followers, avg_views, engagement_rate
       FROM creator_snapshots
      WHERE $1::uuid[] IS NULL OR creator_id = ANY($1::uuid[])
      ORDER BY creator_id, taken_on`,
    [creatorIds ? [...creatorIds] : null],
  );
  const history = new Map<string, TrendPoint[]>();
  for (const row of rows) {
    const list = history.get(row.creator_id) ?? [];
    list.push({ date: row.date, followers: row.followers, avgViews: row.avg_views, engagementRate: row.engagement_rate });
    history.set(row.creator_id, list);
  }
  return history;
}

/** At most `count` points, evenly spread and always ending with the newest: enough for a small chart. */
export function sampleSeries(points: readonly TrendPoint[], count = 13): TrendPoint[] {
  if (points.length <= count) return [...points];
  const step = (points.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, index) => points[Math.round(index * step)] as TrendPoint);
}

/* ---------- Direct offers ---------- */

/** Marks direct offers whose answer-by date has passed as expired. Returns how many. */
export async function expireDirectOffers(db: Queryable): Promise<number> {
  const result = await db.query(
    `UPDATE direct_offers SET status = 'expired', decided_at = now()
      WHERE status IN ('sent', 'countered') AND answer_by <= now()`,
  );
  return result.rowCount ?? 0;
}

/* ---------- Reports ---------- */

export interface ReportCreator {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  platform: Platform;
  genres: Genre[];
  audienceCountry: Market;
  followers: number;
  avgViews: number;
  engagementRate: number;
  trend: Trend;
  /** A few dated points for a small chart, oldest first. */
  series: { date: string; followers: number; avgViews: number }[];
}

export interface ReportContent {
  /** One sentence that says what the report found. */
  headline: string;
  /** What "creators like yours" was read from. */
  focus: { genres: Genre[]; markets: Market[]; basedOn: 'campaigns' | 'watchlist' | 'none' };
  watchlist: (ReportCreator & {
    /** Something open between this brand and the creator, if anything. */
    open: { kind: 'campaign_offer' | 'direct_offer'; title: string } | null;
  })[];
  /** Rising creators the brand does not follow yet, in its usual genres and market. */
  rising: ReportCreator[];
}

export interface ReportRow {
  id: string;
  advertiser_id: string;
  trigger: 'scheduled' | 'manual';
  period_start: string;
  period_end: string;
  content: ReportContent;
  created_at: Date;
}

interface CreatorForReport {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  platform: Platform;
  genres: Genre[];
  audience_country: Market;
  followers: number;
  avg_views: number;
  engagement_rate: number;
}

const REPORT_CREATOR_COLUMNS =
  'id, handle, display_name, avatar_url, platform, genres, audience_country, followers, avg_views, engagement_rate';

export function toReportCreator(row: CreatorForReport, history: readonly TrendPoint[]): ReportCreator {
  // A creator without history yet is shown with one point: what they have today.
  const points = history.length > 0 ? history : [{ date: today(), followers: row.followers, avgViews: row.avg_views, engagementRate: row.engagement_rate }];
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    platform: row.platform,
    genres: row.genres,
    audienceCountry: row.audience_country,
    followers: row.followers,
    avgViews: row.avg_views,
    engagementRate: row.engagement_rate,
    trend: trend(points),
    series: sampleSeries(points).map((point) => ({ date: point.date, followers: point.followers, avgViews: point.avgViews })),
  };
}

/** The genres and markets a brand usually works in: from its campaigns, else from who it follows. */
export async function brandFocus(db: Queryable, advertiserId: string): Promise<ReportContent['focus']> {
  const campaigns = await db.query<{ genres: Genre[]; market: Market }>(
    `SELECT genres, market FROM campaigns WHERE advertiser_id = $1 ORDER BY created_at DESC LIMIT 20`,
    [advertiserId],
  );
  if (campaigns.rows.length > 0) {
    return { genres: mostCommon(campaigns.rows.flatMap((row) => row.genres), 3), markets: mostCommon(campaigns.rows.map((row) => row.market), 2), basedOn: 'campaigns' };
  }
  const followed = await db.query<{ genres: Genre[]; audience_country: Market }>(
    `SELECT c.genres, c.audience_country FROM watchlist w JOIN creators c ON c.id = w.creator_id WHERE w.advertiser_id = $1`,
    [advertiserId],
  );
  if (followed.rows.length > 0) {
    return {
      // The first genre is a creator's main one, so it counts twice.
      genres: mostCommon(followed.rows.flatMap((row) => [row.genres[0] as Genre, ...row.genres]), 3),
      markets: mostCommon(followed.rows.map((row) => row.audience_country), 2),
      basedOn: 'watchlist',
    };
  }
  return { genres: [], markets: [], basedOn: 'none' };
}

/** Creators who are rising by the stated rule, strongest first. Optional filters narrow the field. */
export async function risingCreators(
  db: Queryable,
  filter: { genres?: readonly Genre[]; markets?: readonly Market[]; platform?: Platform; excludeIds?: readonly string[]; limit?: number } = {},
): Promise<ReportCreator[]> {
  const { rows } = await db.query<CreatorForReport>(
    `SELECT ${REPORT_CREATOR_COLUMNS} FROM creators
      WHERE ($1::text[] IS NULL OR genres && $1::text[])
        AND ($2::text[] IS NULL OR audience_country = ANY($2::text[]))
        AND ($3::text IS NULL OR platform = $3)
        AND NOT (id = ANY($4::uuid[]))`,
    [filter.genres?.length ? [...filter.genres] : null, filter.markets?.length ? [...filter.markets] : null, filter.platform ?? null, [...(filter.excludeIds ?? [])]],
  );
  const history = await loadHistory(db, rows.map((row) => row.id));
  return rows
    .map((row) => toReportCreator(row, history.get(row.id) ?? []))
    .filter((creator) => creator.trend.rising)
    // Growth is compared with what the creator's own tier needs, so a small account is not on top by default.
    .sort((a, b) => (b.trend.followers4w ?? 0) / b.trend.risingThreshold - (a.trend.followers4w ?? 0) / a.trend.risingThreshold)
    .slice(0, filter.limit ?? 6);
}

/** Builds a report for one brand from today's data, without storing it. */
export async function buildReport(db: Queryable, advertiserId: string): Promise<ReportContent> {
  const followed = await db.query<CreatorForReport>(
    `SELECT ${REPORT_CREATOR_COLUMNS.split(', ').map((column) => `c.${column}`).join(', ')}
       FROM watchlist w JOIN creators c ON c.id = w.creator_id
      WHERE w.advertiser_id = $1 ORDER BY w.created_at`,
    [advertiserId],
  );
  const ids = followed.rows.map((row) => row.id);
  const history = await loadHistory(db, ids);

  const open = await db.query<{ creator_id: string; kind: 'campaign_offer' | 'direct_offer'; title: string }>(
    `SELECT b.creator_id, 'campaign_offer' AS kind, c.title
       FROM bids b JOIN campaigns c ON c.id = b.campaign_id
      WHERE c.advertiser_id = $1 AND c.status = 'open' AND b.status = 'pending' AND b.creator_id = ANY($2::uuid[])
     UNION ALL
     SELECT d.creator_id, 'direct_offer', d.title
       FROM direct_offers d
      WHERE d.advertiser_id = $1 AND d.status IN ('sent', 'countered') AND d.creator_id = ANY($2::uuid[])`,
    [advertiserId, ids],
  );
  const openByCreator = new Map(open.rows.map((row) => [row.creator_id, { kind: row.kind, title: row.title }]));

  const watchlist = followed.rows
    .map((row) => ({ ...toReportCreator(row, history.get(row.id) ?? []), open: openByCreator.get(row.id) ?? null }))
    // The ones that moved most come first, whichever way.
    .sort((a, b) => Math.abs(b.trend.followers4w ?? 0) - Math.abs(a.trend.followers4w ?? 0));

  const focus = await brandFocus(db, advertiserId);
  const rising = await risingCreators(db, { genres: focus.genres, markets: focus.markets, excludeIds: ids, limit: 5 });

  return { headline: headline(watchlist, rising), focus, watchlist, rising };
}

function headline(watchlist: ReportContent['watchlist'], rising: ReportCreator[]): string {
  if (watchlist.length === 0) {
    return rising.length > 0
      ? `You follow nobody yet. ${count(rising.length, 'creator')} near your usual work ${rising.length === 1 ? 'is' : 'are'} rising.`
      : 'You follow nobody yet, and nobody near your usual work is rising right now.';
  }
  const up = watchlist.filter((creator) => creator.trend.direction === 'rising' || creator.trend.direction === 'up').length;
  const down = watchlist.filter((creator) => creator.trend.direction === 'down').length;
  const parts = [
    watchlist.length === 1
      ? `The creator you follow is ${up ? 'growing' : down ? 'losing ground' : 'holding steady'}.`
      : `Of the ${count(watchlist.length, 'creator')} you follow, ${up} ${up === 1 ? 'is' : 'are'} growing and ${down} ${down === 1 ? 'is' : 'are'} losing ground.`,
  ];
  if (rising.length > 0) parts.push(`${count(rising.length, 'creator')} you do not follow ${rising.length === 1 ? 'is' : 'are'} rising in your usual genres.`);
  return parts.join(' ');
}

/** Builds and stores a report, and tells the brand's open pages. */
export async function createReport(db: Queryable, advertiserId: string, trigger: 'scheduled' | 'manual'): Promise<ReportRow> {
  const content = await buildReport(db, advertiserId);
  const { rows } = await db.query<ReportRow>(
    `INSERT INTO brand_reports (advertiser_id, trigger, period_start, period_end, content)
     VALUES ($1, $2, current_date - 28, current_date, $3)
     RETURNING id, advertiser_id, trigger, to_char(period_start, 'YYYY-MM-DD') AS period_start,
               to_char(period_end, 'YYYY-MM-DD') AS period_end, content, created_at`,
    [advertiserId, trigger, JSON.stringify(content)],
  );
  await announce(db, 'reports');
  return rows[0] as ReportRow;
}

/**
 * Writes the scheduled report for every brand that follows someone and has had none for
 * `intervalDays`. Returns how many were written.
 */
export async function writeDueReports(db: Queryable, intervalDays: number): Promise<number> {
  const due = await db.query<{ advertiser_id: string }>(
    `SELECT DISTINCT w.advertiser_id
       FROM watchlist w
      WHERE NOT EXISTS (
        SELECT 1 FROM brand_reports r
         WHERE r.advertiser_id = w.advertiser_id AND r.trigger = 'scheduled'
           AND r.created_at > now() - make_interval(days => $1::int))`,
    [intervalDays],
  );
  for (const row of due.rows) await createReport(db, row.advertiser_id, 'scheduled');
  return due.rows.length;
}

/* ---------- The scheduled job's part ---------- */

export interface ChoresSummary {
  directOffersExpired: number;
  snapshotsTaken: number;
  reportsWritten: number;
}

/**
 * Everything the scheduled job does besides closing campaigns: expire direct offers nobody
 * answered, take the daily snapshot, write the reports that are due. Each step is safe to repeat.
 */
export async function runChores(pool: Pool, options: { reportIntervalDays?: number } = {}): Promise<ChoresSummary> {
  const directOffersExpired = await expireDirectOffers(pool);
  if (directOffersExpired > 0) await announce(pool, 'direct-offers');
  const snapshotsTaken = await snapshotAllCreators(pool);
  const reportsWritten = await writeDueReports(pool, options.reportIntervalDays ?? 7);
  return { directOffersExpired, snapshotsTaken, reportsWritten };
}

/**
 * Tells open pages to fetch again.
 *
 * It is sent as `job.finished`, the event every page already answers by reloading what it shows.
 * Direct offers and reports belong to accounts, not to a campaign, and an event of their own would
 * have to be taught to every page for the same effect.
 */
export async function announce(db: Queryable, what: 'direct-offers' | 'reports' | 'watchlist'): Promise<void> {
  await publish(db, { type: 'job.finished', job: what }).catch(() => undefined);
}

function mostCommon<T extends string>(values: readonly T[], limit: number): T[] {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([value]) => value);
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}
