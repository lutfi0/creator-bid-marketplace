import { classifyComments } from '@bidbrief/domain';
import type { Pool } from '@bidbrief/infra';
import { createTestPool, FakeLedger, insertTestAdvertiser, insertTestCampaign, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';
import { seedDemoData } from '../src/seed';
import { CREATORS } from '../src/seed/data';

let pool: Pool;
let app: App;

beforeAll(async () => {
  pool = await createTestPool();
});
afterAll(async () => {
  await resetData(pool);
  await pool.end();
});

async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) {
  const response = await app.fastify.inject(payload === undefined ? { method, url } : { method, url, payload: payload as object });
  return { status: response.statusCode, body: response.statusCode === 204 ? null : response.json(), text: response.body };
}

const daysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();

function postBody(index: number, overrides: Record<string, unknown> = {}) {
  return {
    postedAt: daysAgo(2 + index * 5),
    kind: 'review',
    caption: `Post ${index}`,
    views: 30_000,
    likes: 1_800,
    commentsCount: 120,
    shares: 180,
    durationSeconds: 30,
    isSponsored: false,
    ...overrides,
  };
}

describe('posts and what is measured from them', () => {
  let creatorId: string;

  beforeEach(async () => {
    await resetData(pool);
    app = await buildApp({ pool, ledger: new FakeLedger(), feeBps: 1500 });
    // A new account: its figures are its own word.
    creatorId = await insertTestCreator(pool, { followers: 100_000, avgViews: 40_000, engagementRate: 0.12, figuresSource: 'self_reported' });
  });

  it('starts self-reported, with the engagement bonus withheld', async () => {
    const creator = (await call('GET', `/api/creators/${creatorId}`)).body;
    expect(creator).toMatchObject({ figuresSource: 'self_reported', figuresPostCount: 0, figuresMeasuredAt: null, qualityScore: null });

    const campaignId = await insertTestCampaign(pool, await insertTestAdvertiser(pool), { closesIn: 3600 });
    const campaign = (await call('GET', `/api/creators/${creatorId}/campaigns/${campaignId}`)).body;
    // 12% against a tier median of 7.4% would earn the top factor of 1.2 if it were measured.
    expect(campaign.quote.qualityFactor).toBe(1);

    const insights = (await call('GET', `/api/insights/creators/${creatorId}`)).body;
    expect(insights).toMatchObject({ enough: false, postCount: 0, minPosts: 8 });
  });

  it('measures once there are enough posts, and again on every change', async () => {
    for (let index = 0; index < 7; index += 1) {
      const added = await call('POST', `/api/creators/${creatorId}/posts`, postBody(index));
      expect(added.status).toBe(201);
      expect(added.body.creator.figuresSource).toBe('self_reported');
      expect(added.body.creator.avgViews).toBe(40_000);
    }
    const eighth = await call('POST', `/api/creators/${creatorId}/posts`, postBody(7));
    expect(eighth.body.creator).toMatchObject({ figuresSource: 'measured', figuresPostCount: 8, avgViews: 30_000, engagementRate: 0.07 });
    expect(eighth.body.creator.qualityScore).toBeGreaterThan(0);
    expect(eighth.body.insights).toMatchObject({ enough: true, typicalViews: 30_000, engagementRate: 0.07 });
    expect(eighth.body.post).toMatchObject({ kind: 'review', views: 30_000, comments: [] });

    // The stored row is what matching and pricing read.
    const campaignId = await insertTestCampaign(pool, await insertTestAdvertiser(pool), { closesIn: 3600 });
    const campaign = (await call('GET', `/api/creators/${creatorId}/campaigns/${campaignId}`)).body;
    expect(campaign.quote.expectedViews).toBe(Math.round(30_000 * 0.75));

    // Change every post: the figures follow.
    const posts = (await call('GET', `/api/creators/${creatorId}/posts`)).body as { id: string }[];
    expect(posts).toHaveLength(8);
    let last = eighth;
    for (const [index, post] of posts.entries()) {
      last = await call('PUT', `/api/creators/${creatorId}/posts/${post.id}`, postBody(index, { views: 60_000, likes: null, shares: null, commentsCount: 300 }));
      expect(last.status).toBe(200);
    }
    expect(last.body.creator.avgViews).toBe(60_000);
    expect(last.body.insights.engagement).toMatchObject({ likesHiddenShare: 1, likesEstimated: true });

    // Remove one: back under the minimum, so the figures are the creator's word again.
    const removed = await call('DELETE', `/api/creators/${creatorId}/posts/${posts[0]?.id}`);
    expect(removed.body.creator).toMatchObject({ figuresSource: 'self_reported', figuresPostCount: 7, figuresMeasuredAt: null, qualityScore: null });
    expect(removed.body.insights.enough).toBe(false);
  });

  it('keeps measured figures when the profile form is saved, and lets self-reported ones be typed', async () => {
    const profile = {
      handle: 'measured.one',
      displayName: 'Measured One',
      platform: 'tiktok',
      genres: ['beauty'],
      followers: 100_000,
      engagementRate: 0.3,
      avgViews: 999_000,
      audienceCountry: 'DE',
      audienceShare: 0.75,
      displayCurrency: 'EUR',
    };
    const typed = await call('PUT', `/api/creators/${creatorId}`, profile);
    expect(typed.body).toMatchObject({ avgViews: 999_000, engagementRate: 0.3, figuresSource: 'self_reported' });

    for (let index = 0; index < 8; index += 1) await call('POST', `/api/creators/${creatorId}/posts`, postBody(index));
    const saved = await call('PUT', `/api/creators/${creatorId}`, { ...profile, followers: 60_000 });
    expect(saved.body).toMatchObject({ avgViews: 30_000, engagementRate: 0.07, figuresSource: 'measured', followers: 60_000 });
  });

  it('samples comments under a post and counts them', async () => {
    for (let index = 0; index < 8; index += 1) await call('POST', `/api/creators/${creatorId}/posts`, postBody(index, { commentsCount: 0 }));
    const [post] = (await call('GET', `/api/creators/${creatorId}/posts`)).body as { id: string }[];
    const base = `/api/creators/${creatorId}/posts/${post?.id}/comments`;

    const first = await call('POST', base, { authorHandle: 'Lena.K', authorFollowers: 420, text: 'Hab das seit zwei Wochen und bin wirklich zufrieden.' });
    expect(first.status).toBe(201);
    expect(first.body.comment).toMatchObject({ authorHandle: 'lena.k', authorFollowers: 420 });
    await call('POST', base, { authorHandle: 'bot_1', text: '🔥🔥🔥' });
    const third = await call('POST', base, { authorHandle: 'bot_2', authorFollowers: 0, text: 'Follow me for daily pics' });
    expect(third.body.insights.comments).toMatchObject({ sampled: 3, counts: { substantive: 1, emoji: 1, spam: 1 } });

    const posts = (await call('GET', `/api/creators/${creatorId}/posts`)).body as { id: string; commentsCount: number; comments: { id: string }[] }[];
    const stored = posts.find((entry) => entry.id === post?.id);
    expect(stored?.comments).toHaveLength(3);
    expect(stored?.commentsCount).toBe(3);

    const removed = await call('DELETE', `${base}/${stored?.comments[0]?.id}`);
    expect(removed.body.insights.comments.sampled).toBe(2);
    expect((await call('DELETE', `${base}/${stored?.comments[0]?.id}`)).status).toBe(404);
  });

  it('refuses what cannot be a post', async () => {
    const url = `/api/creators/${creatorId}/posts`;
    expect((await call('POST', url, postBody(0, { postedAt: new Date(Date.now() + 86_400_000).toISOString() }))).status).toBe(422);
    expect((await call('POST', url, postBody(0, { views: -1 }))).status).toBe(400);
    expect((await call('POST', url, postBody(0, { kind: 'advert' }))).status).toBe(400);
    expect((await call('PUT', `${url}/00000000-0000-4000-8000-000000000000`, postBody(0))).status).toBe(404);
    const other = await insertTestCreator(pool);
    const added = await call('POST', url, postBody(0));
    // A post can only be changed through its own creator.
    expect((await call('DELETE', `/api/creators/${other}/posts/${added.body.post.id}`)).status).toBe(404);
  });
});

describe('the seeded posts', () => {
  beforeAll(async () => {
    await resetData(pool);
    await seedDemoData(pool, 1500);
    app = await buildApp({ pool, ledger: new FakeLedger(), feeBps: 1500 });
  });

  const idOf = async (handle: string): Promise<string> =>
    (await pool.query<{ id: string }>('SELECT id FROM creators WHERE handle = $1', [handle])).rows[0]?.id as string;
  const insightsOf = async (handle: string) => (await call('GET', `/api/insights/creators/${await idOf(handle)}`)).body;

  it('measure to the figures the creators were seeded with', async () => {
    const { rows } = await pool.query<{ handle: string; avg_views: number; engagement_rate: number; figures_source: string; figures_post_count: number }>(
      'SELECT handle, avg_views, engagement_rate, figures_source, figures_post_count FROM creators',
    );
    expect(rows).toHaveLength(CREATORS.length);
    const selfReported = rows.filter((row) => row.figures_source === 'self_reported').map((row) => row.handle);
    expect(selfReported).toEqual(['tomhaas']);
    for (const row of rows) {
      const seed = CREATORS.find((creator) => creator.handle === row.handle);
      expect([row.handle, row.avg_views]).toEqual([row.handle, seed?.avgViews]);
      expect([row.handle, row.engagement_rate]).toEqual([row.handle, seed?.engagementRate]);
      if (row.figures_source === 'measured') {
        expect(row.figures_post_count).toBeGreaterThanOrEqual(12);
        expect(row.figures_post_count).toBeLessThanOrEqual(30);
      }
    }
  });

  it('show healthy accounts as healthy', async () => {
    for (const handle of ['milabrandt', 'theakoch', 'jonasreyes']) {
      const insights = await insightsOf(handle);
      expect([handle, insights.flags]).toEqual([handle, []]);
      expect(insights.score).toBeGreaterThanOrEqual(75);
      expect(insights.comments.sampled).toBeGreaterThan(50);
    }
    // Comedy with few long comments still does well on conversation.
    const jonas = await insightsOf('jonasreyes');
    expect(jonas.lines.find((line: { part: string }) => line.part === 'conversation').points).toBeGreaterThanOrEqual(24);
  });

  it('show the accounts with a problem for what they are', async () => {
    const codes = async (handle: string): Promise<string[]> => (await insightsOf(handle)).flags.map((flag: { code: string }) => flag.code);

    expect(await codes('jakefield')).toEqual(expect.arrayContaining(['low_effort_comments', 'repeated_comments', 'empty_accounts', 'comment_bursts']));
    expect((await insightsOf('jakefield')).score).toBeLessThanOrEqual(40);
    expect(await codes('emrecelik')).toContain('engagement_pod');

    const hidden = await insightsOf('clarameier');
    expect(hidden.engagement).toMatchObject({ likesHiddenShare: 1, likesEstimated: true });
    expect(hidden.confidence.level).not.toBe('high');
    expect((await insightsOf('annawolf')).engagement.likesHiddenShare).toBeGreaterThan(0.2);

    const viral = await insightsOf('devonbrooks');
    expect(viral.viral).toHaveLength(1);
    expect(viral.viral[0].multiple).toBeGreaterThan(5);
    expect(viral.typicalViews).toBe(205_000);

    expect((await insightsOf('idafischer')).sponsored.label).not.toBe('holds');
    expect((await insightsOf('tomhaas')).enough).toBe(false);
  });

  it('never repeat a real comment often enough to look bought', async () => {
    const { rows } = await pool.query<{ handle: string; text: string }>(
      `SELECT c.handle, pc.text FROM post_comments pc JOIN creator_posts p ON p.id = pc.post_id JOIN creators c ON c.id = p.creator_id
        WHERE c.handle <> 'jakefield'`,
    );
    const byCreator = new Map<string, { id: string; authorHandle: string; authorFollowers: null; text: string; postedAt: Date }[]>();
    for (const [index, row] of rows.entries()) {
      byCreator.set(row.handle, [...(byCreator.get(row.handle) ?? []), { id: String(index), authorHandle: 'x', authorFollowers: null, text: row.text, postedAt: new Date(0) }]);
    }
    // The same rule the measurement applies: a longer text seen three times is a repeat.
    const repeats = [...byCreator].filter(([, comments]) => classifyComments(comments).some((entry) => entry.category === 'repeat')).map(([handle]) => handle);
    expect(repeats).toEqual([]);
    expect(rows.length).toBeGreaterThan(5_000);
  });

  it('carry the measurement into the list of creators, without anything about budgets', async () => {
    const identities = await call('GET', '/api/identities');
    const mila = identities.body.creators.find((creator: { handle: string }) => creator.handle === 'milabrandt');
    expect(mila).toMatchObject({ figuresSource: 'measured', avgViews: 52_000, engagementRate: 0.089 });
    expect(mila.qualityScore).toBeGreaterThanOrEqual(75);
    expect(typeof mila.figuresMeasuredAt).toBe('string');

    const id = await idOf('milabrandt');
    for (const response of [await call('GET', `/api/insights/creators/${id}`), await call('GET', `/api/creators/${id}/posts`)]) {
      expect(response.status).toBe(200);
      expect(response.text).not.toMatch(/budget|spentMinor|maxCpm/i);
    }
  });
});
