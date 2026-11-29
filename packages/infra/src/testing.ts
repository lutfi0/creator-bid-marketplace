import pg from 'pg';
import { createPool, type Pool } from './db';
import type { Ledger, LedgerTransaction, PostResult } from './ledger';
import { runMigrations } from './migrate';

/**
 * Helpers for integration tests. They run against a real Postgres, because the things worth
 * testing here (row locks, transactions, constraints) do not exist in a mock.
 */

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://bidbrief:bidbrief@localhost:5432/bidbrief_test';

/** Creates the test database if needed, brings its schema up to date and returns a pool. */
export async function createTestPool(): Promise<Pool> {
  const url = new URL(TEST_DATABASE_URL);
  const database = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(database) || !database.includes('test')) {
    throw new Error(`Refusing to run tests against "${database}". The database name must contain "test".`);
  }

  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).toString() });
  await admin.connect();
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (exists.rowCount === 0) {
      // Two test processes may get here together. The loser's error is fine: the database exists.
      await admin.query(`CREATE DATABASE ${database}`).catch(() => undefined);
    }
  } finally {
    await admin.end();
  }

  const pool = createPool(TEST_DATABASE_URL, 12);
  await runMigrations(pool);
  return pool;
}

export async function resetData(pool: Pool): Promise<void> {
  await pool.query('TRUNCATE job_runs, ledger_outbox, bids, campaigns, creators, advertisers, creator_identities, payment_events RESTART IDENTITY CASCADE');
}

/** An in-memory ledger that behaves like the real one where it matters: idempotency and balances. */
export class FakeLedger implements Ledger {
  readonly transactions: LedgerTransaction[] = [];
  readonly balances = new Map<string, number>();
  /** While true, every post fails the way an unreachable ledger would. */
  down = false;
  private readonly byKey = new Map<string, number>();

  async post(idempotencyKey: string, transaction: LedgerTransaction): Promise<PostResult> {
    if (this.down) return { ok: false, error: 'ledger unreachable', retryable: true };
    const known = this.byKey.get(idempotencyKey);
    if (known !== undefined) return { ok: true, transactionId: known };

    const next = new Map(this.balances);
    for (const posting of transaction.postings) {
      next.set(posting.source, (next.get(posting.source) ?? 0) - posting.amount);
      next.set(posting.destination, (next.get(posting.destination) ?? 0) + posting.amount);
    }
    for (const [address, balance] of next) {
      if (balance < 0 && address !== 'world') return { ok: false, error: 'INSUFFICIENT_FUND', retryable: false };
    }
    for (const [address, balance] of next) this.balances.set(address, balance);

    this.transactions.push(transaction);
    this.byKey.set(idempotencyKey, this.transactions.length);
    return { ok: true, transactionId: this.transactions.length };
  }
}

interface CampaignOverrides {
  budgetMinor?: number;
  targetCpmMinor?: number;
  maxCpmMinor?: number;
  minCreators?: number;
  feeBps?: number;
  /** Seconds from now. Negative for a deadline in the past. */
  closesIn?: number;
  platform?: string;
  market?: string;
  genres?: string[];
  currency?: string;
}

export async function insertTestAdvertiser(pool: Pool, name = 'Test Brand'): Promise<string> {
  const { rows } = await pool.query<{ id: string }>("INSERT INTO advertisers (name, country) VALUES ($1, 'DE') RETURNING id", [name]);
  return rows[0]?.id as string;
}

let handleCounter = 0;

export async function insertTestCreator(
  pool: Pool,
  overrides: Partial<{
    handle: string;
    platform: string;
    genres: string[];
    followers: number;
    engagementRate: number;
    avgViews: number;
    audienceCountry: string;
    audienceShare: number;
    /** Tests of the marketplace rules work with measured figures unless they say otherwise. */
    figuresSource: 'measured' | 'self_reported';
  }> = {},
): Promise<string> {
  handleCounter += 1;
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO creators (handle, display_name, platform, genres, followers, engagement_rate, avg_views,
                           audience_country, audience_share, figures_source)
     VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [
      overrides.handle ?? `creator${handleCounter}_${Date.now() % 100000}`,
      overrides.platform ?? 'tiktok',
      overrides.genres ?? ['beauty'],
      overrides.followers ?? 120_000,
      overrides.engagementRate ?? 0.074,
      overrides.avgViews ?? 40_000,
      overrides.audienceCountry ?? 'DE',
      overrides.audienceShare ?? 0.75,
      overrides.figuresSource ?? 'measured',
    ],
  );
  return rows[0]?.id as string;
}

export async function insertTestCampaign(pool: Pool, advertiserId: string, overrides: CampaignOverrides = {}): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO campaigns (advertiser_id, title, brief, type, platform, market, genres, currency, budget_minor,
                            target_cpm_minor, max_cpm_minor, min_creators, fee_bps, bidding_deadline)
     VALUES ($1, 'Test campaign', 'A brief that is long enough.', 'product', $2, $3, $4, $5, $6, $7, $8, $9, $10,
             now() + make_interval(secs => $11))
     RETURNING id`,
    [
      advertiserId,
      overrides.platform ?? 'tiktok',
      overrides.market ?? 'DE',
      overrides.genres ?? ['beauty'],
      overrides.currency ?? 'EUR',
      overrides.budgetMinor ?? 100_000,
      overrides.targetCpmMinor ?? 1500,
      overrides.maxCpmMinor ?? 1800,
      overrides.minCreators ?? 2,
      overrides.feeBps ?? 1500,
      overrides.closesIn ?? -1,
    ],
  );
  return rows[0]?.id as string;
}

export async function insertTestBid(
  pool: Pool,
  campaignId: string,
  creatorId: string,
  amountMinor: number,
  expectedViews = 30_000,
  qualityFactor = 1,
): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO bids (campaign_id, creator_id, amount_minor, expected_views, quality_factor, match_score)
     VALUES ($1, $2, $3, $4, $5, 80) RETURNING id`,
    [campaignId, creatorId, amountMinor, expectedViews, qualityFactor],
  );
  return rows[0]?.id as string;
}
