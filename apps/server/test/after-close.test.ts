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
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';

let pool: Pool;
let app: App;
let advertiserId: string;
let creatorId: string;
let campaignId: string;

beforeAll(async () => {
  pool = await createTestPool();
});
afterAll(async () => {
  await pool.end();
});
beforeEach(async () => {
  await resetData(pool);
  app = await buildApp({ pool, ledger: new FakeLedger(), feeBps: 1500 });
  advertiserId = await insertTestAdvertiser(pool, 'Luma Beauty');
  creatorId = await insertTestCreator(pool);
  campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, budgetMinor: 1_000_000 });
});

async function request(method: 'GET' | 'PUT', url: string, payload?: unknown) {
  const response = await app.fastify.inject({ method, url, payload: payload as object | undefined });
  return { status: response.statusCode, body: response.body ? response.json() : null, text: response.body };
}

/** Marks the campaign closed with the creator's bid decided, the way the worker leaves it. */
async function closeWith(status: 'won' | 'lost'): Promise<void> {
  await insertTestBid(pool, campaignId, creatorId, 30_000);
  await pool.query(
    `UPDATE bids SET status = $2, rank = 1, decided_at = now(), loss_reason = $3 WHERE campaign_id = $1`,
    [campaignId, status, status === 'lost' ? 'exceeds_remaining_budget' : null],
  );
  await pool.query(
    `UPDATE campaigns SET status = 'closed', closed_at = now(), spent_minor = 0, refund_minor = budget_minor, winners = 0 WHERE id = $1`,
    [campaignId],
  );
}

describe('one campaign, as a creator sees it', () => {
  it('is available while open and still after it closed, if the creator bid', async () => {
    const open = await request('GET', `/api/creators/${creatorId}/campaigns/${campaignId}`);
    expect(open.status).toBe(200);
    expect(open.body.match.eligible).toBe(true);
    expect(open.text).not.toMatch(/budget/i);

    await closeWith('won');
    const closed = await request('GET', `/api/creators/${creatorId}/campaigns/${campaignId}`);
    expect(closed.status).toBe(200);
    expect(closed.body.status).toBe('closed');
    expect(closed.body.ownBid.status).toBe('won');
    expect(closed.body.ownBid.deliverBy).not.toBeNull();
    expect(closed.text).not.toMatch(/budget/i);
  });

  it('is not found for a creator who does not qualify and never bid', async () => {
    const gamer = await insertTestCreator(pool, { genres: ['gaming'] });
    expect((await request('GET', `/api/creators/${gamer}/campaigns/${campaignId}`)).status).toBe(404);
  });
});

/** The uploaded cut has been approved by the brand. The steps before that are covered in delivery.test.ts. */
async function approveVideo(): Promise<void> {
  await pool.query(
    `UPDATE bids SET delivery_stage = 'approved', delivery_version = 1, last_upload_at = now(), approved_at = now() WHERE campaign_id = $1`,
    [campaignId],
  );
}

describe('delivering the video', () => {
  const link = 'https://www.tiktok.com/@creator/video/7300000000000000000';

  it('stores the link of an approved video and shows it to the advertiser', async () => {
    await closeWith('won');
    await approveVideo();

    const { status, body } = await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}/delivery`, { url: link });

    expect(status).toBe(200);
    expect(body.delivery.url).toBe(link);
    const advertiser = await request('GET', `/api/advertisers/${advertiserId}/campaigns/${campaignId}`);
    expect(advertiser.body.bids[0].delivery.url).toBe(link);
  });

  it('is refused for a creator who did not win', async () => {
    await closeWith('lost');
    const { status, body } = await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}/delivery`, { url: link });
    expect(status).toBe(409);
    expect(body.error.code).toBe('not_accepted');
  });

  it('is refused while bidding is still open', async () => {
    await insertTestBid(pool, campaignId, creatorId, 30_000);
    expect((await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}/delivery`, { url: link })).status).toBe(409);
  });

  it.each([
    ['a link from another platform', 'https://www.instagram.com/reel/abc/', 422],
    ['a look-alike domain', 'https://nottiktok.com/video/1', 422],
    ['a link without https', 'http://www.tiktok.com/@creator/video/1', 400],
    ['something that is not a link', 'my video', 400],
  ])('refuses %s', async (_name, url, expected) => {
    await closeWith('won');
    expect((await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}/delivery`, { url })).status).toBe(expected);
  });
});

describe('activity', () => {
  it('tells a creator about new matches, then about the result, without the budget', async () => {
    const before = await request('GET', `/api/creators/${creatorId}/activity`);
    expect(before.body.map((item: { kind: string }) => item.kind)).toEqual(['new_match']);

    await closeWith('won');
    const after = await request('GET', `/api/creators/${creatorId}/activity`);
    expect(after.body.map((item: { kind: string }) => item.kind)).toEqual(['won']);
    expect(after.body[0]).toMatchObject({ amountMinor: 30_000, delivered: false });
    expect(after.text).not.toMatch(/budget/i);
  });

  it('warns a creator when a campaign they bid on closes within a day', async () => {
    await insertTestBid(pool, campaignId, creatorId, 30_000);
    const { body } = await request('GET', `/api/creators/${creatorId}/activity`);
    expect(body.map((item: { kind: string }) => item.kind)).toEqual(['closing_soon']);
  });

  it('tells an advertiser about offers, the close and delivered videos', async () => {
    await insertTestBid(pool, campaignId, creatorId, 30_000);
    const open = await request('GET', `/api/advertisers/${advertiserId}/activity`);
    expect(open.body.map((item: { kind: string }) => item.kind).sort()).toEqual(['closing_soon', 'offers_received']);

    await pool.query('DELETE FROM bids');
    await closeWith('won');
    await approveVideo();
    await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}/delivery`, { url: 'https://www.tiktok.com/@c/video/1' });
    const closed = await request('GET', `/api/advertisers/${advertiserId}/activity`);
    expect(closed.body.map((item: { kind: string }) => item.kind).sort()).toEqual(['campaign_closed', 'video_delivered']);
  });
});
