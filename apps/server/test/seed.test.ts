import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dispatchOutbox, type Pool } from '@bidbrief/infra';
import { createTestPool, FakeLedger, resetData } from '@bidbrief/infra/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';
import { seedDemoData, type SeedSummary } from '../src/seed';
import { DEMO_CLIPS } from '../src/services/demo-clips';
import { BRANDS, CREATOR_PHOTO_HANDLES, CREATORS, photoFileName } from '../src/seed/data';

let pool: Pool;
let app: App;
let summary: SeedSummary | null;
let uploadDir: string;

beforeAll(async () => {
  pool = await createTestPool();
  await resetData(pool);
  summary = await seedDemoData(pool, 1500);
  uploadDir = await mkdtemp(path.join(tmpdir(), 'bidbrief-seed-'));
  app = await buildApp({ pool, ledger: new FakeLedger(), feeBps: 1500, uploads: { dir: uploadDir } });
});
afterAll(async () => {
  await resetData(pool);
  await pool.end();
  await rm(uploadDir, { recursive: true, force: true });
});

async function get(url: string) {
  const response = await app.fastify.inject({ method: 'GET', url });
  return { status: response.statusCode, body: response.json(), text: response.body };
}

async function idOf(table: 'creators' | 'advertisers', column: 'handle' | 'name', value: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(`SELECT id FROM ${table} WHERE ${column} = $1`, [value]);
  return rows[0]?.id as string;
}

describe('the demo data', () => {
  it('fills the marketplace and does nothing on a second run', async () => {
    expect(summary).toMatchObject({ advertisers: 14, creators: 64, campaigns: 49, closed: 21 });
    expect(summary?.bids).toBeGreaterThan(180);
    expect(summary?.deliveries).toBeGreaterThan(40);

    expect(await seedDemoData(pool, 1500)).toBeNull();
    const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM campaigns WHERE visibility = 'public'`);
    expect(rows[0]?.n).toBe(49);
  });

  it('gives every brand a logo and leaves some creators without a photo', async () => {
    const logos = await pool.query<{ with_logo: number; without: number }>(
      'SELECT count(logo_url)::int AS with_logo, (count(*) - count(logo_url))::int AS without FROM advertisers',
    );
    expect(logos.rows[0]).toEqual({ with_logo: 14, without: 0 });
    expect(new Set(BRANDS.map((brand) => brand.slug)).size).toBe(BRANDS.length);
    expect(BRANDS.every((brand) => /^[a-z0-9-]+$/.test(brand.slug))).toBe(true);

    const photos = await pool.query<{ handle: string; avatar_url: string }>('SELECT handle, avatar_url FROM creators WHERE avatar_url IS NOT NULL');
    expect(photos.rows.map((row) => row.handle).sort()).toEqual([...CREATOR_PHOTO_HANDLES].sort());
    for (const row of photos.rows) expect(row.avatar_url).toBe(`/img/creators/${photoFileName(row.handle)}`);
    expect(CREATOR_PHOTO_HANDLES).toEqual(expect.arrayContaining(['milabrandt', 'jonasreyes', 'theakoch']));
    expect(CREATOR_PHOTO_HANDLES).not.toContain('benruiz');
    expect(CREATOR_PHOTO_HANDLES).not.toContain('elenafried');
    expect(new Set(CREATORS.map((creator) => creator.handle)).size).toBe(CREATORS.length);
  });

  it('closed its past campaigns by the rules: dated in the past, within budget, every offer decided', async () => {
    const { rows } = await pool.query<{
      title: string;
      budget_minor: number;
      spent_minor: number;
      refund_minor: number;
      payout_minor: number;
      fee_minor: number;
      winners: number;
      min_creators: number;
      late: boolean;
      before_deadline: boolean;
      won: number;
      paid: number;
      cost: number;
      undecided: number;
      wrong_date: number;
      over_cap: number;
      offers: number;
    }>(
      `SELECT c.title, c.budget_minor, c.spent_minor, c.refund_minor, c.payout_minor, c.fee_minor, c.winners, c.min_creators,
              c.closed_at >= now() AS late, c.closed_at < c.bidding_deadline AS before_deadline,
              count(b.id) FILTER (WHERE b.status = 'won')::int AS won,
              coalesce(sum(b.amount_minor) FILTER (WHERE b.status = 'won'), 0)::int AS paid,
              coalesce(sum(b.cost_minor) FILTER (WHERE b.status = 'won'), 0)::int AS cost,
              count(b.id) FILTER (WHERE b.status = 'pending')::int AS undecided,
              count(b.id) FILTER (WHERE b.decided_at <> c.closed_at OR b.placed_at >= c.bidding_deadline)::int AS wrong_date,
              count(b.id) FILTER (WHERE b.status = 'won' AND b.cost_minor > c.budget_minor / c.min_creators)::int AS over_cap,
              count(b.id)::int AS offers
         FROM campaigns c LEFT JOIN bids b ON b.campaign_id = c.id
        WHERE c.status = 'closed'
        GROUP BY c.id`,
    );

    // The 21 campaigns that closed by bidding, and the one direct deal: it is held to the same rules.
    expect(rows).toHaveLength(22);
    for (const row of rows) {
      expect(row, row.title).toMatchObject({ late: false, before_deadline: false, undecided: 0, wrong_date: 0, over_cap: 0 });
      expect(row.spent_minor + row.refund_minor, row.title).toBe(row.budget_minor);
      expect(row.payout_minor + row.fee_minor, row.title).toBe(row.spent_minor);
      expect(row.won, row.title).toBe(row.winners);
      expect(row.paid, row.title).toBe(row.payout_minor);
      expect(row.cost, row.title).toBe(row.spent_minor);
    }
    // One campaign found nobody, and at least one had more offers than its money could take.
    expect(rows.filter((row) => row.offers === 0 && row.winners === 0)).toHaveLength(1);
    expect(rows.some((row) => row.won < row.offers)).toBe(true);
    expect(rows.filter((row) => row.offers >= 5).length).toBeGreaterThanOrEqual(12);
  });

  it('only marks videos as delivered for winners, after the close and before today', async () => {
    const { rows } = await pool.query<{ wrong: number; delivered: number; waiting: number }>(
      `SELECT count(*) FILTER (WHERE b.delivered_at IS NOT NULL AND (b.status <> 'won' OR b.delivered_at <= c.closed_at OR b.delivered_at >= now()
                                 OR b.delivery_url !~ (CASE c.platform WHEN 'tiktok' THEN '^https://www\\.tiktok\\.com/' ELSE '^https://www\\.instagram\\.com/' END)))::int AS wrong,
              count(*) FILTER (WHERE b.delivered_at IS NOT NULL)::int AS delivered,
              count(*) FILTER (WHERE b.status = 'won' AND b.delivered_at IS NULL)::int AS waiting
         FROM bids b JOIN campaigns c ON c.id = b.campaign_id`,
    );
    expect(rows[0]?.wrong).toBe(0);
    expect(rows[0]?.delivered).toBe(summary?.deliveries);
    expect(rows[0]?.waiting).toBeGreaterThan(0);
  });

  it('leaves the two campaigns of the tour for the scheduled job', async () => {
    const { rows } = await pool.query<{ title: string; status: string; seconds: number; offers: number }>(
      `SELECT c.title, c.status, extract(epoch FROM c.bidding_deadline - now())::float8 AS seconds,
              (SELECT count(*)::int FROM bids b WHERE b.campaign_id = c.id AND b.status = 'pending') AS offers
         FROM campaigns c WHERE c.title IN ('Night Drive EP teaser', 'Winter skin routine') ORDER BY c.title`,
    );
    const [night, winter] = rows;
    // One of the seven named offers is from a creator far too large for this campaign, so the rules leave it out.
    expect(night).toMatchObject({ status: 'open', offers: 6 });
    expect(night?.seconds).toBeLessThan(0);
    expect(winter).toMatchObject({ status: 'open', offers: 7 });
    expect(winter?.seconds).toBeGreaterThan(200);
    expect(winter?.seconds).toBeLessThanOrEqual(240);
  });

  it('gives the creator of the tour a past, open offers and campaigns she has not answered yet', async () => {
    const mila = await idOf('creators', 'handle', 'milabrandt');

    const bids = (await get(`/api/creators/${mila}/bids`)).body as {
      campaign: { title: string; advertiserId: string };
      bid: { status: string; delivery: unknown };
    }[];
    const titles = (status: string) => bids.filter((entry) => entry.bid.status === status).map((entry) => entry.campaign.title);
    expect(titles('won').length).toBeGreaterThanOrEqual(4);
    expect(titles('lost').length).toBeGreaterThanOrEqual(2);
    expect(bids.filter((entry) => entry.bid.status === 'won' && entry.bid.delivery).length).toBeGreaterThanOrEqual(3);
    expect(titles('pending')).toEqual(expect.arrayContaining(['Winter skin routine', 'Night Drive EP teaser', 'Try the smarter way to save']));
    expect(bids.every((entry) => typeof entry.campaign.advertiserId === 'string')).toBe(true);

    const open = (await get(`/api/creators/${mila}/campaigns`)).body as { title: string; advertiserId: string; ownBid: unknown }[];
    const unanswered = open.filter((campaign) => !campaign.ownBid).map((campaign) => campaign.title);
    expect(unanswered).toContain('Launch of the Glow Renew Serum');
    expect(unanswered.length).toBeGreaterThanOrEqual(3);
    expect(open.find((campaign) => campaign.title === 'Try the smarter way to save')?.ownBid).not.toBeNull();

    const activity = await get(`/api/creators/${mila}/activity`);
    expect(activity.body.length).toBeGreaterThan(8);
    expect(activity.body.every((item: { advertiserId?: string }) => typeof item.advertiserId === 'string')).toBe(true);
    for (const response of [activity, await get(`/api/creators/${mila}/bids`), await get(`/api/creators/${mila}/campaigns`)]) {
      expect(response.text).not.toMatch(/budgetMinor|budget_minor|spentMinor|maxCpm/);
    }
  });

  it('has open campaigns with many offers, with one and with none', async () => {
    const { rows } = await pool.query<{ offers: number }>(
      `SELECT (SELECT count(*)::int FROM bids b WHERE b.campaign_id = c.id) AS offers
         FROM campaigns c WHERE c.status = 'open' AND c.bidding_deadline > now() + interval '10 minutes'`,
    );
    const offers = rows.map((row) => row.offers);
    expect(offers).toHaveLength(26);
    expect(offers.filter((n) => n === 0)).toHaveLength(1);
    expect(offers.filter((n) => n === 1).length).toBeGreaterThanOrEqual(1);
    expect(offers.filter((n) => n >= 5).length).toBeGreaterThanOrEqual(9);
  });

  it('shows a brand to creators with its history', async () => {
    const luma = await idOf('advertisers', 'name', 'Luma Beauty');
    const { body, text } = await get(`/api/brands/${luma}`);
    expect(body).toMatchObject({ name: 'Luma Beauty', logoUrl: '/img/brands/luma-beauty.png', campaignsRun: 6, campaignsOpen: 3 });
    expect(body.creatorsPaid).toBeGreaterThan(5);
    expect(body.videosDelivered).toBeGreaterThan(3);
    expect(text).not.toMatch(/budget|spent/i);
  });

  it('has direct offers in every state, a watchlist with history behind it, and a report', async () => {
    const offers = await pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM direct_offers GROUP BY status ORDER BY status`);
    expect(Object.fromEntries(offers.rows.map((row) => [row.status, row.n]))).toEqual({ accepted: 1, countered: 1, declined: 1, expired: 1, sent: 2 });

    // The accepted one is a private campaign with one accepted offer, agreed in the past.
    const deal = await pool.query(
      `SELECT c.visibility, c.status, c.winners, c.refund_minor, c.closed_at < now() - interval '1 day' AS past, d.agreed_minor, b.amount_minor, b.status AS bid
         FROM direct_offers d JOIN campaigns c ON c.id = d.campaign_id JOIN bids b ON b.campaign_id = c.id`,
    );
    expect(deal.rows).toHaveLength(1);
    expect(deal.rows[0]).toMatchObject({ visibility: 'private', status: 'closed', winners: 1, refund_minor: 0, past: true, bid: 'won' });
    expect(deal.rows[0].agreed_minor).toBe(deal.rows[0].amount_minor);

    // Thirteen weekly points per creator, the newest equal to the profile.
    const history = await pool.query<{ points: number; current: boolean }>(
      `SELECT count(*)::int AS points, bool_or(s.taken_on = current_date AND s.followers = c.followers AND s.avg_views = c.avg_views) AS current
         FROM creators c JOIN creator_snapshots s ON s.creator_id = c.id GROUP BY c.id`,
    );
    expect(history.rows).toHaveLength(64);
    expect(history.rows.every((row) => row.points === 13 && row.current)).toBe(true);

    // "Rising" is read from that history by the rule: a handful, not everyone and not nobody.
    const luma = await idOf('advertisers', 'name', 'Luma Beauty');
    const rising = (await get(`/api/advertisers/${luma}/rising?scope=all`)).body.creators as { handle: string; trend: { rising: boolean } }[];
    expect(rising.length).toBeGreaterThanOrEqual(5);
    expect(rising.length).toBeLessThanOrEqual(12);
    expect(rising.every((creator) => creator.trend.rising)).toBe(true);

    const watchlist = (await get(`/api/advertisers/${luma}/watchlist`)).body;
    expect(watchlist.ids).toHaveLength(7);
    const reports = (await get(`/api/advertisers/${luma}/reports`)).body;
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ trigger: 'scheduled' });
    expect(reports[0].content.watchlist).toHaveLength(7);

    // The creator of the tour has a direct offer to answer.
    const mila = await idOf('creators', 'handle', 'milabrandt');
    const direct = (await get(`/api/creators/${mila}/direct-offers`)).body;
    expect(direct).toHaveLength(1);
    expect(direct[0]).toMatchObject({ status: 'sent', advertiser: { name: 'Luma Beauty' } });
  });

  it('sends every queued booking to the ledger in order, and every closed campaign ends at zero', async () => {
    const ledger = new FakeLedger();
    const result = await dispatchOutbox(pool, ledger, 200);

    expect(result.failed).toBe(0);
    // A reservation per campaign, a settlement per closed one and a payout per completed delivery.
    // Plus the reservation and the settlement of the one direct deal in the demo data.
    expect(result.posted).toBe(49 + 21 + (summary?.deliveries ?? 0) + 2);
    const pending = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ledger_outbox WHERE status = 'pending'`);
    expect(pending.rows[0]?.n).toBe(0);

    const closed = await pool.query<{ id: string }>(`SELECT id FROM campaigns WHERE status = 'closed'`);
    for (const { id } of closed.rows) expect(ledger.balances.get(`campaigns:${id.replaceAll('-', '')}:budget`)).toBe(0);

    // What a creator is still owed in the ledger is exactly what is held for videos not finished yet.
    const held = await pool.query<{ creator_id: string; held: number }>(
      `SELECT creator_id, sum(amount_minor)::int AS held FROM bids WHERE status = 'won' AND payout_released_at IS NULL GROUP BY creator_id`,
    );
    const heldBy = new Map(held.rows.map((row) => [row.creator_id.replaceAll('-', ''), row.held]));
    for (const [address, balance] of ledger.balances) {
      const match = /^creators:([0-9a-f]+):payable$/.exec(address);
      if (match) expect(balance).toBe(heldBy.get(match[1] as string) ?? 0);
    }
  });

  it('gives every delivery a history that could have happened', async () => {
    const { rows } = await pool.query<{
      stage: string | null;
      version: number;
      revision_used: boolean;
      delivered: boolean;
      released: boolean;
      files: number;
      kinds: string[];
      in_order: boolean;
      in_window: boolean;
    }>(
      `SELECT b.delivery_stage AS stage, b.delivery_version AS version, b.revision_used,
              b.delivered_at IS NOT NULL AS delivered, b.payout_released_at IS NOT NULL AS released,
              (SELECT count(*)::int FROM delivery_files f WHERE f.bid_id = b.id) AS files,
              coalesce((SELECT array_agg(e.kind ORDER BY e.created_at, e.id) FROM delivery_events e WHERE e.bid_id = b.id), '{}') AS kinds,
              coalesce((SELECT bool_and(e.created_at > c.closed_at AND e.created_at < now()) FROM delivery_events e WHERE e.bid_id = b.id), true) AS in_window,
              coalesce((SELECT bool_and(f.created_at = e.created_at) FROM delivery_files f
                          JOIN delivery_events e ON e.bid_id = f.bid_id AND e.version = f.version AND e.kind IN ('uploaded', 'revised')
                         WHERE f.bid_id = b.id), true) AS in_order
         FROM bids b JOIN campaigns c ON c.id = b.campaign_id
        WHERE b.status = 'won' AND c.status = 'closed'`,
    );
    expect(rows.length).toBeGreaterThan(100);

    const seen = new Set<string>();
    for (const row of rows) {
      const stage = row.stage ?? 'awaiting_upload';
      seen.add(stage);
      const kinds = row.kinds.filter((kind) => kind !== 'downloaded' && kind !== 'note');
      expect(row.in_window).toBe(true);
      expect(row.in_order).toBe(true);
      expect(row.files).toBe(row.version);
      expect(row.delivered).toBe(stage === 'completed');
      expect(row.released).toBe(stage === 'completed');
      expect(row.revision_used).toBe(kinds.includes('revision_requested'));

      const withRevision = ['uploaded', 'revision_requested', 'revised'];
      const approval = kinds.includes('auto_approved') ? 'auto_approved' : 'approved';
      const expected: Record<string, string[][]> = {
        awaiting_upload: [[]],
        in_review: [['uploaded'], withRevision],
        revision_requested: [['uploaded', 'revision_requested']],
        approved: [['uploaded', approval], [...withRevision, approval]],
        completed: [
          ['uploaded', approval, 'link_submitted', 'payout_released'],
          [...withRevision, approval, 'link_submitted', 'payout_released'],
        ],
      };
      expect(expected[stage]).toContainEqual(kinds);
    }
    // Every stage is there to look at on first start, and the history has both special cases.
    expect([...seen].sort()).toEqual(['approved', 'awaiting_upload', 'completed', 'in_review', 'revision_requested']);
    expect(rows.some((row) => row.kinds.includes('auto_approved'))).toBe(true);
    expect(rows.filter((row) => row.stage === 'completed' && row.revision_used).length).toBeGreaterThan(5);

    // Nothing in review is old enough for the job to approve it the moment the stack starts.
    const overdue = await pool.query(`SELECT 1 FROM bids WHERE delivery_stage = 'in_review' AND last_upload_at < now() - interval '4 days'`);
    expect(overdue.rowCount).toBe(0);
  });

  it('leaves the creator of the tour one video to upload and one revision to make', async () => {
    const mila = await idOf('creators', 'handle', 'milabrandt');
    const { rows } = await pool.query<{ stage: string | null; title: string }>(
      `SELECT b.delivery_stage AS stage, c.title FROM bids b JOIN campaigns c ON c.id = b.campaign_id
        WHERE b.creator_id = $1 AND b.status = 'won' AND b.delivered_at IS NULL`,
      [mila],
    );
    expect(rows.map((row) => row.stage).sort((a, b) => String(a).localeCompare(String(b)))).toEqual([null, 'revision_requested']);

    const revision = rows.find((row) => row.stage === 'revision_requested');
    const campaign = await pool.query<{ id: string }>('SELECT id FROM campaigns WHERE title = $1', [revision?.title]);
    const { status, body } = await get(`/api/creators/${mila}/bids/${campaign.rows[0]?.id}/delivery`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ stage: 'revision_requested', version: 1, revisionUsed: true, waitingFor: 'creator' });
    expect(body.actions).toEqual(['upload', 'note']);
    expect(body.events.at(-1)).toMatchObject({ actor: 'brand', kind: 'revision_requested' });
    expect(body.events.at(-1).note.length).toBeGreaterThan(20);

    // A seeded version plays: the demo clip is written to the upload directory when first asked for.
    const video = await app.fastify.inject({ method: 'GET', url: body.files[0].url });
    expect(video.statusCode).toBe(200);
    expect(video.rawPayload.subarray(4, 8).toString('latin1')).toBe('ftyp');
  });

  it('gives the chosen deliveries their own video, at the size on record', async () => {
    for (const clip of DEMO_CLIPS) {
      const { rows } = await pool.query<{ creator_id: string; campaign_id: string; size_bytes: number }>(
        `SELECT b.creator_id, b.campaign_id, f.size_bytes FROM delivery_files f
           JOIN bids b ON b.id = f.bid_id JOIN campaigns c ON c.id = b.campaign_id JOIN creators cr ON cr.id = b.creator_id
          WHERE cr.handle = $1 AND c.title = $2 AND f.stored_name = $3`,
        [clip.handle, clip.campaignTitle, clip.file],
      );
      expect(rows.length, clip.file).toBeGreaterThan(0);

      const { body } = await get(`/api/creators/${rows[0]?.creator_id}/bids/${rows[0]?.campaign_id}/delivery`);
      const video = await app.fastify.inject({ method: 'GET', url: body.files[0].url });
      expect(video.statusCode).toBe(200);
      expect(video.rawPayload.length).toBe(Number(rows[0]?.size_bytes));
      expect(video.rawPayload.length).toBeGreaterThan(100_000);
    }
  });
});
