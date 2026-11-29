import type { Pool } from '@bidbrief/infra';
import {
  createTestPool,
  FakeLedger,
  insertTestAdvertiser,
  insertTestBid,
  insertTestCampaign,
  insertTestCreator,
  resetData,
} from '@bidbrief/infra/testing';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDueCampaigns } from '../src/close';
import { runOnce } from '../src/run';

const log = pino({ level: 'silent' });
let pool: Pool;
let advertiserId: string;

beforeAll(async () => {
  pool = await createTestPool();
});
afterAll(async () => {
  await pool.end();
});
beforeEach(async () => {
  await resetData(pool);
  advertiserId = await insertTestAdvertiser(pool);
});

async function campaign(id: string) {
  return (await pool.query('SELECT * FROM campaigns WHERE id = $1', [id])).rows[0];
}
async function bids(campaignId: string) {
  return (await pool.query('SELECT * FROM bids WHERE campaign_id = $1 ORDER BY rank NULLS LAST, id', [campaignId])).rows;
}
async function outbox(campaignId: string) {
  return (await pool.query('SELECT * FROM ledger_outbox WHERE campaign_id = $1 ORDER BY created_at, id', [campaignId])).rows;
}

describe('which campaigns are closed', () => {
  it('closes a campaign whose deadline has passed and leaves the others open', async () => {
    const due = await insertTestCampaign(pool, advertiserId, { closesIn: -5 });
    const notYet = await insertTestCampaign(pool, advertiserId, { closesIn: 3600 });

    const { closed } = await closeDueCampaigns(pool);

    expect(closed.map((c) => c.campaignId)).toEqual([due]);
    expect((await campaign(due)).status).toBe('closed');
    expect((await campaign(notYet)).status).toBe('open');
  });

  it('closes a campaign without bids and returns its whole budget', async () => {
    const id = await insertTestCampaign(pool, advertiserId, { budgetMinor: 250_000 });

    await closeDueCampaigns(pool);

    const row = await campaign(id);
    expect(row.status).toBe('closed');
    expect(row.winners).toBe(0);
    expect(row.spent_minor).toBe(0);
    expect(row.refund_minor).toBe(250_000);
    const [settle] = await outbox(id);
    expect(settle.payload.postings).toHaveLength(1);
    expect(settle.payload.postings[0].amount).toBe(250_000);
  });
});

describe('what a close writes', () => {
  it('decides every pending bid, stores the totals and queues one settlement, all consistent', async () => {
    const id = await insertTestCampaign(pool, advertiserId, { budgetMinor: 100_000, minCreators: 2 });
    const [a, b, c, withdrawn] = await Promise.all([1, 2, 3, 4].map(() => insertTestCreator(pool)));
    await insertTestBid(pool, id, a as string, 40_000, 40_000); // cost 46,000
    await insertTestBid(pool, id, b as string, 40_000, 39_000); // cost 46,000
    await insertTestBid(pool, id, c as string, 30_000, 28_000); // cost 34,500, does not fit
    const gone = await insertTestBid(pool, id, withdrawn as string, 1_000, 30_000);
    await pool.query("UPDATE bids SET status = 'withdrawn' WHERE id = $1", [gone]);

    await closeDueCampaigns(pool);

    const row = await campaign(id);
    const decided = (await bids(id)).filter((bid) => bid.status !== 'withdrawn');
    expect(decided.map((bid) => bid.status)).toEqual(['won', 'won', 'lost']);
    expect(decided[2].loss_reason).toBe('exceeds_remaining_budget');
    expect(decided.every((bid) => bid.decided_at !== null)).toBe(true);
    expect((await bids(id)).find((bid) => bid.id === gone).status).toBe('withdrawn');

    expect(row.winners).toBe(2);
    expect(row.spent_minor).toBe(92_000);
    expect(row.payout_minor + row.fee_minor).toBe(row.spent_minor);
    expect(row.spent_minor + row.refund_minor).toBe(row.budget_minor);

    const rows = await outbox(id);
    expect(rows).toHaveLength(1);
    const posted = rows[0].payload.postings.reduce((sum: number, p: { amount: number }) => sum + p.amount, 0);
    expect(posted).toBe(row.budget_minor);
  });

  it('writes nothing at all when any part of the close fails', async () => {
    const id = await insertTestCampaign(pool, advertiserId);
    await insertTestBid(pool, id, await insertTestCreator(pool), 20_000);
    // A settlement row that already exists makes the last write of the close fail.
    await pool.query("INSERT INTO ledger_outbox (campaign_id, kind, payload) VALUES ($1, 'settle', '{}')", [id]);

    const outcome = await closeDueCampaigns(pool);

    expect(outcome.failed.map((one) => one.campaignId)).toEqual([id]);
    expect((await campaign(id)).status).toBe('open');
    expect((await bids(id))[0].status).toBe('pending');
  });

  it('closes the campaigns behind one that cannot be closed', async () => {
    // The oldest due campaign is picked first, and it is the one that fails.
    const broken = await insertTestCampaign(pool, advertiserId, { closesIn: -60 });
    await pool.query("INSERT INTO ledger_outbox (campaign_id, kind, payload) VALUES ($1, 'settle', '{}')", [broken]);
    const behind = [await insertTestCampaign(pool, advertiserId, { closesIn: -30 }), await insertTestCampaign(pool, advertiserId, { closesIn: -5 })];

    const outcome = await closeDueCampaigns(pool);

    expect(outcome.closed.map((one) => one.campaignId)).toEqual(behind);
    expect(outcome.failed.map((one) => one.campaignId)).toEqual([broken]);
    expect((await campaign(broken)).status).toBe('open');
    // And the next run, with the cause removed, closes it.
    await pool.query('DELETE FROM ledger_outbox WHERE campaign_id = $1', [broken]);
    expect((await closeDueCampaigns(pool)).closed.map((one) => one.campaignId)).toEqual([broken]);
  });
});

describe('running more than once', () => {
  it('changes nothing on a second run', async () => {
    const id = await insertTestCampaign(pool, advertiserId);
    await insertTestBid(pool, id, await insertTestCreator(pool), 20_000);
    await insertTestBid(pool, id, await insertTestCreator(pool), 25_000);

    await closeDueCampaigns(pool);
    const firstCampaign = await campaign(id);
    const firstBids = await bids(id);

    const { closed: second } = await closeDueCampaigns(pool);

    expect(second).toEqual([]);
    expect(await campaign(id)).toEqual(firstCampaign);
    expect(await bids(id)).toEqual(firstBids);
    expect(await outbox(id)).toHaveLength(1);
  });

  it('closes each campaign exactly once when several workers run at the same time', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const id = await insertTestCampaign(pool, advertiserId);
      await insertTestBid(pool, id, await insertTestCreator(pool), 20_000);
      ids.push(id);
    }

    const runs = await Promise.all([closeDueCampaigns(pool), closeDueCampaigns(pool), closeDueCampaigns(pool), closeDueCampaigns(pool)]);

    const closedIds = runs.flatMap((run) => run.closed).map((c) => c.campaignId);
    expect(runs.flatMap((run) => run.failed)).toEqual([]);
    expect(closedIds).toHaveLength(12);
    expect(new Set(closedIds)).toEqual(new Set(ids));
    const settlements = await pool.query("SELECT count(*)::int AS n FROM ledger_outbox WHERE kind = 'settle'");
    expect(settlements.rows[0].n).toBe(12);
  });
});

describe('a bid that arrives while the deadline passes', () => {
  it('is either part of the close or refused, never lost in between', async () => {
    const id = await insertTestCampaign(pool, advertiserId, { closesIn: -1 });
    const creatorId = await insertTestCreator(pool);

    // A bid transaction that began just before the deadline holds its shared lock on the campaign.
    const bidding = await pool.connect();
    await bidding.query('BEGIN');
    await bidding.query('SELECT 1 FROM campaigns WHERE id = $1 FOR SHARE', [id]);
    await bidding.query(
      'INSERT INTO bids (campaign_id, creator_id, amount_minor, expected_views, quality_factor, match_score) VALUES ($1, $2, 20000, 30000, 1, 80)',
      [id, creatorId],
    );

    // The worker runs now. It must not close the campaign from under that bid.
    expect(await closeDueCampaigns(pool)).toEqual({ closed: [], failed: [] });
    expect((await campaign(id)).status).toBe('open');

    await bidding.query('COMMIT');
    bidding.release();

    // On the next run the bid is there and is decided with the rest.
    const { closed } = await closeDueCampaigns(pool);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.bids).toBe(1);
    expect((await bids(id))[0].status).toBe('won');
  });
});

describe('the ledger', () => {
  it('receives the reservation and the settlement, and the campaign account ends at zero', async () => {
    const ledger = new FakeLedger();
    const id = await insertTestCampaign(pool, advertiserId, { budgetMinor: 100_000 });
    await pool.query(
      `INSERT INTO ledger_outbox (campaign_id, kind, payload) VALUES ($1, 'reserve', $2)`,
      [id, JSON.stringify({ reference: 'r', metadata: {}, postings: [{ amount: 100_000, asset: 'EUR/2', source: 'world', destination: `campaigns:${id.replaceAll('-', '')}:budget` }] })],
    );
    await insertTestBid(pool, id, await insertTestCreator(pool), 20_000);

    const summary = await runOnce(pool, ledger, log);

    expect(summary).toEqual({ campaignsClosed: 1, ledgerPosted: 2, ledgerFailed: 0, videosAutoApproved: 0 });
    expect(ledger.balances.get(`campaigns:${id.replaceAll('-', '')}:budget`)).toBe(0);
    expect(ledger.balances.get('platform:fees')).toBe(3_000);
    expect((await outbox(id)).every((row) => row.status === 'posted')).toBe(true);
  });

  it('being down delays the booking and loses nothing', async () => {
    const ledger = new FakeLedger();
    ledger.down = true;
    const id = await insertTestCampaign(pool, advertiserId, { budgetMinor: 100_000 });
    await pool.query(
      `INSERT INTO ledger_outbox (campaign_id, kind, payload) VALUES ($1, 'reserve', $2)`,
      [id, JSON.stringify({ reference: 'r', metadata: {}, postings: [{ amount: 100_000, asset: 'EUR/2', source: 'world', destination: `campaigns:${id.replaceAll('-', '')}:budget` }] })],
    );
    await insertTestBid(pool, id, await insertTestCreator(pool), 20_000);

    const first = await runOnce(pool, ledger, log);

    // The marketplace decision stands even though the ledger could not be reached.
    expect(first.campaignsClosed).toBe(1);
    expect(first.ledgerPosted).toBe(0);
    expect((await campaign(id)).status).toBe('closed');
    expect((await outbox(id)).map((row) => row.status)).toEqual(['pending', 'pending']);
    expect(ledger.transactions).toHaveLength(0);

    ledger.down = false;
    const second = await runOnce(pool, ledger, log);
    const third = await runOnce(pool, ledger, log);

    expect(second).toEqual({ campaignsClosed: 0, ledgerPosted: 2, ledgerFailed: 0, videosAutoApproved: 0 });
    expect(third).toEqual({ campaignsClosed: 0, ledgerPosted: 0, ledgerFailed: 0, videosAutoApproved: 0 });
    expect(ledger.transactions).toHaveLength(2);
    expect(ledger.transactions.map((t) => t.reference)).toEqual(['r', `campaign:${id}:settle`]);
  });

  it('records every run', async () => {
    await runOnce(pool, new FakeLedger(), log);
    const { rows } = await pool.query('SELECT * FROM job_runs');
    expect(rows).toHaveLength(1);
    expect(rows[0].finished_at).not.toBeNull();
    expect(rows[0].error).toBeNull();
  });
});
