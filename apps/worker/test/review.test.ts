import { autoApproveOverdue, autoApproveSeconds, type Pool } from '@bidbrief/infra';
import { createTestPool, FakeLedger, insertTestAdvertiser, insertTestBid, insertTestCampaign, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runOnce } from '../src/run';

const log = pino({ level: 'silent' });
const DAY = 86_400;
let pool: Pool;
let campaignId: string;

beforeAll(async () => {
  pool = await createTestPool();
});
afterAll(async () => {
  await pool.end();
});
beforeEach(async () => {
  await resetData(pool);
  campaignId = await insertTestCampaign(pool, await insertTestAdvertiser(pool), { closesIn: 3600 });
  await pool.query(`UPDATE campaigns SET status = 'closed', closed_at = now(), spent_minor = 0, refund_minor = budget_minor, winners = 0 WHERE id = $1`, [
    campaignId,
  ]);
});

/** An accepted offer whose video was uploaded `daysAgo` days ago and is in the given stage. */
async function delivery(stage: 'in_review' | 'revision_requested' | 'approved', daysAgo: number): Promise<string> {
  const bidId = await insertTestBid(pool, campaignId, await insertTestCreator(pool), 30_000);
  await pool.query(
    `UPDATE bids SET status = 'won', rank = 1, decided_at = now(), delivery_stage = $2, delivery_version = 1,
            last_upload_at = now() - make_interval(secs => $3), revision_used = $4,
            approved_at = CASE WHEN $2 = 'approved' THEN now() END
      WHERE id = $1`,
    [bidId, stage, daysAgo * DAY, stage === 'revision_requested'],
  );
  return bidId;
}

const stageOf = async (bidId: string): Promise<string> => (await pool.query('SELECT delivery_stage FROM bids WHERE id = $1', [bidId])).rows[0].delivery_stage;
const events = async (bidId: string) => (await pool.query('SELECT actor, kind, version FROM delivery_events WHERE bid_id = $1 ORDER BY id', [bidId])).rows;

describe('a review that takes too long', () => {
  it('is approved by the job once the review period has passed, and not before', async () => {
    const overdue = await delivery('in_review', 5.1);
    const recent = await delivery('in_review', 4.9);
    const withCreator = await delivery('revision_requested', 9);

    const summary = await runOnce(pool, new FakeLedger(), log);

    expect(summary.videosAutoApproved).toBe(1);
    expect(await stageOf(overdue)).toBe('approved');
    expect(await events(overdue)).toEqual([{ actor: 'system', kind: 'auto_approved', version: 1 }]);
    // Still inside the period, or waiting for the creator: the job leaves both alone.
    expect(await stageOf(recent)).toBe('in_review');
    expect(await stageOf(withCreator)).toBe('revision_requested');
    expect(await events(recent)).toEqual([]);
  });

  it('approves each video once, however many runs overlap', async () => {
    const ids = await Promise.all([delivery('in_review', 6), delivery('in_review', 7), delivery('in_review', 8)]);

    const runs = await Promise.all([1, 2, 3, 4].map(() => autoApproveOverdue(pool, 5 * DAY)));

    expect(runs.flat().map((one) => one.bidId).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(await events(id)).toHaveLength(1);
    expect(await autoApproveOverdue(pool, 5 * DAY)).toEqual([]);
  });

  it('does not touch a video the brand already approved', async () => {
    const approved = await delivery('approved', 30);
    expect(await autoApproveOverdue(pool, 5 * DAY)).toEqual([]);
    expect(await events(approved)).toEqual([]);
  });

  it('takes the length of the review period from the environment', () => {
    expect(autoApproveSeconds({})).toBe(5 * DAY);
    expect(autoApproveSeconds({ REVIEW_AUTO_APPROVE_DAYS: '2' })).toBe(2 * DAY);
    expect(autoApproveSeconds({ REVIEW_AUTO_APPROVE_DAYS: '0.5' })).toBe(DAY / 2);
    expect(autoApproveSeconds({ REVIEW_AUTO_APPROVE_DAYS: 'soon' })).toBe(5 * DAY);
    expect(autoApproveSeconds({ REVIEW_AUTO_APPROVE_DAYS: '-1' })).toBe(5 * DAY);
  });
});
