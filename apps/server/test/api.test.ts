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
let ledger: FakeLedger;
let advertiserId: string;

beforeAll(async () => {
  pool = await createTestPool();
});
afterAll(async () => {
  await pool.end();
});
beforeEach(async () => {
  await resetData(pool);
  ledger = new FakeLedger();
  app = await buildApp({ pool, ledger, feeBps: 1500 });
  advertiserId = await insertTestAdvertiser(pool, 'Luma Beauty');
});

const campaignBody = {
  title: 'Launch of the Glow Renew Serum',
  brief: 'Show the serum in your morning routine.',
  type: 'product',
  platform: 'tiktok',
  market: 'DE',
  genres: ['beauty'],
  minFollowers: 10_000,
  minEngagementRate: 0.03,
  currency: 'EUR',
  budgetMinor: 1_200_000,
  targetCpmMinor: 1500,
  maxCpmMinor: 1800,
  minCreators: 5,
  closesInSeconds: 3600,
};

async function request(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) {
  const response = await app.fastify.inject({ method, url, payload: payload as object | undefined });
  return { status: response.statusCode, body: response.body ? response.json() : null, text: response.body };
}

describe('creating a campaign', () => {
  it('stores it, copies the platform fee and reserves the budget in the ledger', async () => {
    const { status, body } = await request('POST', `/api/advertisers/${advertiserId}/campaigns`, campaignBody);

    expect(status).toBe(201);
    expect(body.feeBps).toBe(1500);
    expect(body.creatorCapMinor).toBe(240_000);
    await expect.poll(() => ledger.transactions.length).toBe(1);
    expect(ledger.transactions[0]?.postings[0]?.amount).toBe(1_200_000);
  });

  it('keeps the reservation queued when the ledger is down', async () => {
    ledger.down = true;
    const { status, body } = await request('POST', `/api/advertisers/${advertiserId}/campaigns`, campaignBody);

    expect(status).toBe(201);
    await expect
      .poll(async () => (await pool.query('SELECT attempts FROM ledger_outbox WHERE campaign_id = $1', [body.id])).rows[0]?.attempts)
      .toBe(1);
    const queued = await pool.query('SELECT status FROM ledger_outbox WHERE campaign_id = $1', [body.id]);
    expect(queued.rows[0].status).toBe('pending');
  });

  it.each([
    ['a max CPM below the target', { maxCpmMinor: 1000 }, 400],
    ['a deadline less than a minute away', { closesInSeconds: 10 }, 400],
    ['a negative budget', { budgetMinor: -5 }, 400],
    ['a budget with cents as a fraction', { budgetMinor: 100.5 }, 400],
    ['an unknown market', { market: 'XX' }, 400],
    ['both kinds of deadline', { biddingDeadline: '2030-01-01T00:00:00Z' }, 400],
    ['a deadline in a year that does not exist', { closesInSeconds: undefined, biddingDeadline: '0000-01-01T00:00:00Z' }, 400],
  ])('refuses %s', async (_name, change, expected) => {
    const { status } = await request('POST', `/api/advertisers/${advertiserId}/campaigns`, { ...campaignBody, ...change });
    expect(status).toBe(expected);
  });

  it('refuses an absolute deadline that is already in the past', async () => {
    const { closesInSeconds: _unused, ...rest } = campaignBody;
    const { status, body } = await request('POST', `/api/advertisers/${advertiserId}/campaigns`, {
      ...rest,
      biddingDeadline: '2020-01-01T00:00:00Z',
    });
    expect(status).toBe(422);
    expect(body.error.code).toBe('deadline_too_soon');
  });
});

describe('what a creator sees', () => {
  it('lists matching campaigns, best match first, and leaves out the ones they do not qualify for', async () => {
    const creatorId = await insertTestCreator(pool, { genres: ['beauty', 'lifestyle'] });
    const secondary = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, genres: ['lifestyle'] });
    const primary = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, genres: ['beauty'] });
    await insertTestCampaign(pool, advertiserId, { closesIn: 3600, genres: ['gaming'] });
    await insertTestCampaign(pool, advertiserId, { closesIn: 3600, platform: 'instagram' });
    await insertTestCampaign(pool, advertiserId, { closesIn: -5 });

    const { body } = await request('GET', `/api/creators/${creatorId}/campaigns`);

    expect(body.map((c: { id: string }) => c.id)).toEqual([primary, secondary]);
    expect(body[0].match.score).toBeGreaterThan(body[1].match.score);
  });

  it('shows the brand how sound each audience is, beside the offer', async () => {
    const measured = await insertTestCreator(pool, { handle: 'measured' });
    const typed = await insertTestCreator(pool, { handle: 'typed' });
    await pool.query("UPDATE creators SET figures_source = 'measured', quality_score = 41, audience_share = 0.8 WHERE id = $1", [measured]);
    await pool.query("UPDATE creators SET figures_source = 'self_reported', quality_score = NULL WHERE id = $1", [typed]);
    const campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600 });
    for (const id of [measured, typed]) await request('PUT', `/api/creators/${id}/bids/${campaignId}`, { amountMinor: 30_000 });

    const { body } = await request('GET', `/api/advertisers/${advertiserId}/campaigns/${campaignId}`);

    const seen = Object.fromEntries(body.bids.map((bid: { creator: { handle: string } }) => [bid.creator.handle, bid.creator]));
    expect(seen.measured).toMatchObject({ qualityScore: 41, selfReported: false, audienceShare: 0.8 });
    expect(seen.typed).toMatchObject({ qualityScore: null, selfReported: true });
  });

  it('puts the better paid campaign first when two match equally well', async () => {
    const creatorId = await insertTestCreator(pool, { genres: ['beauty'] });
    const modest = await insertTestCampaign(pool, advertiserId, { closesIn: 600, targetCpmMinor: 1_000, maxCpmMinor: 2_000 });
    const richer = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, targetCpmMinor: 1_600, maxCpmMinor: 2_000 });

    const { body } = await request('GET', `/api/creators/${creatorId}/campaigns`);

    expect(body[0].match.score).toBe(body[1].match.score);
    expect(body.map((c: { id: string }) => c.id)).toEqual([richer, modest]);
  });

  it('gives a creator who is held to the limit per creator no way to work out the budget', async () => {
    // So large that the limit per creator (budget / minimum creators), not the maximum CPM, caps them.
    const creatorId = await insertTestCreator(pool, { followers: 400_000, avgViews: 100_000 });
    const campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, budgetMinor: 700_000, minCreators: 7 });

    const seen = await request('GET', `/api/creators/${creatorId}/campaigns/${campaignId}`);

    expect(seen.status).toBe(200);
    expect(seen.body.quote.ceilingReason).toBe('creator_cap');
    // The limit itself is visible. The number it would have to be multiplied by is not.
    expect(seen.text).not.toMatch(/minCreators|min_creators|creatorCap\b|creatorCapMinor|budget/i);
  });

  it('never includes the advertiser budget, in the list or after bidding', async () => {
    const creatorId = await insertTestCreator(pool);
    const campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, budgetMinor: 7_654_321 });

    const list = await request('GET', `/api/creators/${creatorId}/campaigns`);
    const placed = await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 30_000 });
    const mine = await request('GET', `/api/creators/${creatorId}/bids`);

    for (const response of [list, placed, mine]) {
      expect(response.status).toBe(200);
      expect(response.text).not.toMatch(/budget/i);
      expect(response.text).not.toContain('7654321');
      expect(response.text).not.toMatch(/maxCpm/i);
    }
  });
});

describe('placing a bid', () => {
  let creatorId: string;
  let campaignId: string;
  let ceiling: number;

  beforeEach(async () => {
    creatorId = await insertTestCreator(pool);
    campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, budgetMinor: 1_000_000, minCreators: 4 });
    const { body } = await request('GET', `/api/creators/${creatorId}/campaigns`);
    ceiling = body[0].quote.ceilingMinor;
  });

  it('accepts a bid at the ceiling and refuses one cent more', async () => {
    const over = await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: ceiling + 1 });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('bid_not_acceptable');

    const at = await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: ceiling });
    expect(at.status).toBe(200);
    expect(at.body.ownBid.amountMinor).toBe(ceiling);
    expect(at.body.ownBid.status).toBe('pending');
  });

  it('keeps one bid per creator: a second bid replaces the first', async () => {
    await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 30_000 });
    await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 25_000 });

    const { rows } = await pool.query('SELECT amount_minor FROM bids WHERE campaign_id = $1', [campaignId]);
    expect(rows).toEqual([{ amount_minor: 25_000 }]);
  });

  it('stores the creator value the quote was based on', async () => {
    await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 30_000 });
    const { rows } = await pool.query('SELECT expected_views, quality_factor FROM bids WHERE campaign_id = $1', [campaignId]);
    expect(rows[0]).toEqual({ expected_views: 30_000, quality_factor: 1 });
  });

  it('refuses a creator who does not meet the requirements', async () => {
    const gamer = await insertTestCreator(pool, { genres: ['gaming'] });
    const { status, body } = await request('PUT', `/api/creators/${gamer}/bids/${campaignId}`, { amountMinor: 30_000 });
    expect(status).toBe(422);
    expect(body.error.code).toBe('not_eligible');
    expect(body.error.details.failed).toEqual(['genre']);
  });

  it('refuses a bid, and a withdrawal, once the deadline has passed', async () => {
    await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 30_000 });
    await pool.query("UPDATE campaigns SET bidding_deadline = now() - interval '1 second' WHERE id = $1", [campaignId]);

    const late = await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 20_000 });
    const withdraw = await request('DELETE', `/api/creators/${creatorId}/bids/${campaignId}`);

    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('bidding_closed');
    expect(withdraw.status).toBe(409);
    const { rows } = await pool.query('SELECT amount_minor, status FROM bids WHERE campaign_id = $1', [campaignId]);
    expect(rows).toEqual([{ amount_minor: 30_000, status: 'pending' }]);
  });

  it('lets a creator withdraw and bid again while bidding is open', async () => {
    await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 30_000 });
    expect((await request('DELETE', `/api/creators/${creatorId}/bids/${campaignId}`)).status).toBe(204);
    expect((await request('GET', `/api/creators/${creatorId}/campaigns`)).body[0].ownBid).toBeNull();

    const again = await request('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 28_000 });
    expect(again.body.ownBid.status).toBe('pending');
  });
});

describe('what an advertiser sees', () => {
  it('projects the result while bidding is open, with the same rules the close uses', async () => {
    const campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, budgetMinor: 100_000, minCreators: 2 });
    await insertTestBid(pool, campaignId, await insertTestCreator(pool), 40_000, 40_000);
    await insertTestBid(pool, campaignId, await insertTestCreator(pool), 40_000, 39_000);
    await insertTestBid(pool, campaignId, await insertTestCreator(pool), 30_000, 28_000);

    const { body } = await request('GET', `/api/advertisers/${advertiserId}/campaigns/${campaignId}`);

    expect(body.campaign.budgetMinor).toBe(100_000);
    expect(body.summary).toMatchObject({ bids: 3, winners: 2, spentMinor: 92_000, refundMinor: 8_000 });
    expect(body.bids.map((bid: { status: string; outcome: { status: string } }) => [bid.status, bid.outcome.status])).toEqual([
      ['pending', 'won'],
      ['pending', 'won'],
      ['pending', 'lost'],
    ]);
  });

  it('holds the result against the target after the engagement adjustment', async () => {
    const campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600 });
    await insertTestBid(pool, campaignId, await insertTestCreator(pool), 20_000, 20_000);
    await pool.query('UPDATE bids SET quality_factor = 0.8 WHERE campaign_id = $1', [campaignId]);

    const { body } = await request('GET', `/api/advertisers/${advertiserId}/campaigns/${campaignId}`);

    expect(body.summary).toMatchObject({ winners: 1, blendedCpmMinor: 1150, effectiveCpmMinor: 1438 });
  });

  it('cannot open a campaign that belongs to another advertiser', async () => {
    const other = await insertTestAdvertiser(pool, 'Other Brand');
    const campaignId = await insertTestCampaign(pool, other, { closesIn: 3600 });
    expect((await request('GET', `/api/advertisers/${advertiserId}/campaigns/${campaignId}`)).status).toBe(404);
  });

  it('previews how many creators match and what blocks the rest', async () => {
    await insertTestCreator(pool);
    await insertTestCreator(pool, { followers: 2_000 });
    await insertTestCreator(pool, { platform: 'instagram' });
    const { closesInSeconds: _a, title: _b, brief: _c, type: _d, ...terms } = campaignBody;

    const { status, body } = await request('POST', '/api/campaigns/preview', terms);

    expect(status).toBe(200);
    expect(body.creatorsOnPlatformAndMarket).toBe(2);
    expect(body.eligibleCreators).toBe(1);
    expect(body.blockers).toEqual({ min_followers: 1 });
  });
});

describe('profiles', () => {
  const creator = {
    handle: 'New.Creator',
    displayName: 'New Creator',
    platform: 'tiktok',
    genres: ['beauty'],
    followers: 50_000,
    engagementRate: 0.08,
    avgViews: 20_000,
    audienceCountry: 'DE',
    audienceShare: 0.8,
    displayCurrency: 'USD',
  };

  it('refuses an audience share too small to be stored', async () => {
    const { status, body } = await request('POST', '/api/creators', { ...creator, audienceShare: 0.0001 });
    expect(status).toBe(400);
    expect(body.error.details[0].field).toBe('audienceShare');
  });

  it('creates a creator, normalises the handle and refuses a duplicate', async () => {
    const first = await request('POST', '/api/creators', creator);
    const second = await request('POST', '/api/creators', creator);

    expect(first.status).toBe(201);
    expect(first.body.handle).toBe('new.creator');
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('handle_taken');
  });

  it('keeps a picture and a bio, leaves them alone when an edit does not mention them, and removes them on null', async () => {
    const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMC';
    const { body: created } = await request('POST', '/api/creators', { ...creator, avatarUrl: photo, bio: '  Skincare, slowly.  ' });
    expect(created.avatarUrl).toBe(photo);
    expect(created.bio).toBe('Skincare, slowly.');
    expect(typeof created.createdAt).toBe('string');

    const { body: edited } = await request('PUT', `/api/creators/${created.id}`, { ...creator, followers: 60_000 });
    expect(edited.followers).toBe(60_000);
    expect(edited.avatarUrl).toBe(photo);
    expect(edited.bio).toBe('Skincare, slowly.');

    const { body: cleared } = await request('PUT', `/api/creators/${created.id}`, { ...creator, avatarUrl: null, bio: '' });
    expect(cleared.avatarUrl).toBeNull();
    expect(cleared.bio).toBeNull();
  });

  it.each([
    ['an address on another site', 'https://example.com/me.jpg'],
    ['a path outside the pictures folder', '/api/identities'],
    ['a path that climbs out of the folder', '/img/../api/identities'],
    ['a picture format that can carry scripts', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='],
    ['a picture that is too large', `data:image/png;base64,${'A'.repeat(200_000)}`],
  ])('refuses %s as a profile picture', async (_name, avatarUrl) => {
    const { status, body } = await request('POST', '/api/creators', { ...creator, avatarUrl });
    expect(status).toBe(400);
    expect(body.error.details[0].field).toBe('avatarUrl');
  });

  it('accepts a picture served by the site', async () => {
    const { status, body } = await request('POST', '/api/creators', { ...creator, avatarUrl: '/img/creators/new-creator.jpg' });
    expect(status).toBe(201);
    expect(body.avatarUrl).toBe('/img/creators/new-creator.jpg');
  });

  it('lets a brand edit its name, logo and description', async () => {
    const { status, body } = await request('PUT', `/api/advertisers/${advertiserId}`, {
      name: 'Luma Skincare',
      country: 'FR',
      logoUrl: '/img/brands/luma-beauty.png',
      about: 'Skincare with short ingredient lists.',
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: 'Luma Skincare', country: 'FR', logoUrl: '/img/brands/luma-beauty.png', about: 'Skincare with short ingredient lists.' });

    const { body: renamed } = await request('PUT', `/api/advertisers/${advertiserId}`, { name: 'Luma', country: 'FR' });
    expect(renamed.logoUrl).toBe('/img/brands/luma-beauty.png');

    const missing = await request('PUT', '/api/advertisers/00000000-0000-4000-8000-000000000000', { name: 'Nobody', country: 'DE' });
    expect(missing.status).toBe(404);
  });

  it('shows a creator who a brand is and how active it is, and nothing about its money', async () => {
    const winner = await insertTestCreator(pool);
    const closed = await insertTestCampaign(pool, advertiserId, { closesIn: -5, budgetMinor: 987_654 });
    await insertTestCampaign(pool, advertiserId, { closesIn: 3600, budgetMinor: 987_654 });
    await insertTestBid(pool, closed, winner, 30_000);
    await pool.query(
      `UPDATE bids SET status = 'won', rank = 1, decided_at = now(), delivery_url = 'https://www.tiktok.com/@a/video/1', delivered_at = now(),
              delivery_stage = 'completed', payout_released_at = now()
        WHERE campaign_id = $1`,
      [closed],
    );

    const { status, body, text } = await request('GET', `/api/brands/${advertiserId}`);

    expect(status).toBe(200);
    expect(body).toMatchObject({ name: 'Luma Beauty', campaignsRun: 2, campaignsOpen: 1, creatorsPaid: 1, videosDelivered: 1 });
    expect(text).not.toMatch(/budget|spent|987654/i);
  });

  it('does not let a profile edit change a bid that is already placed', async () => {
    const { body: created } = await request('POST', '/api/creators', creator);
    const campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, budgetMinor: 1_000_000 });
    await request('PUT', `/api/creators/${created.id}/bids/${campaignId}`, { amountMinor: 20_000 });

    await request('PUT', `/api/creators/${created.id}`, { ...creator, avgViews: 900_000 });

    const { rows } = await pool.query('SELECT expected_views FROM bids WHERE campaign_id = $1', [campaignId]);
    expect(rows[0].expected_views).toBe(16_000);
  });
});
