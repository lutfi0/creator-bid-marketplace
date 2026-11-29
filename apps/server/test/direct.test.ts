import { announce, createReport, dispatchOutbox, expireDirectOffers, runChores, snapshotAllCreators, type CreatorRow, type Pool } from '@bidbrief/infra';
import { createTestPool, FakeLedger, insertTestAdvertiser, insertTestCampaign, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';
import { plan } from '../src/assistant/rules';
import { runTool, TOOL_NAMES, type ToolContext } from '../src/assistant/tools';

let pool: Pool;
let app: App;
let ledger: FakeLedger;
let brandId: string;
let otherBrandId: string;
let creatorId: string;
let otherCreatorId: string;

beforeAll(async () => {
  pool = await createTestPool();
});
afterAll(async () => {
  await pool.end();
});
beforeEach(async () => {
  await resetData(pool);
  ledger = new FakeLedger();
  // No key: the assistant runs on its rule-based engine, as it does in the demo.
  app = await buildApp({ pool, ledger, feeBps: 1500, assistant: { apiKey: null, monthlyAllowance: 3 } });
  brandId = await insertTestAdvertiser(pool, 'Luma Beauty');
  otherBrandId = await insertTestAdvertiser(pool, 'Other Brand');
  creatorId = await insertTestCreator(pool, { handle: 'milabrandt', genres: ['beauty', 'lifestyle'], followers: 128_000, avgViews: 52_000, engagementRate: 0.089, audienceShare: 0.78 });
  otherCreatorId = await insertTestCreator(pool, { handle: 'theakoch', genres: ['beauty', 'fashion'], followers: 46_000, avgViews: 21_000, engagementRate: 0.094, audienceShare: 0.84 });
  await pool.query(`UPDATE creators SET display_name = 'Mila Brandt' WHERE id = $1`, [creatorId]);
  await pool.query(`UPDATE creators SET display_name = 'Thea Koch' WHERE id = $1`, [otherCreatorId]);
});

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
async function call(method: Method, url: string, payload?: object) {
  const response = await app.fastify.inject({ method, url, ...(payload ? { payload } : {}) });
  let body: any = null;
  try {
    body = response.body ? response.json() : null;
  } catch {
    body = null;
  }
  return { status: response.statusCode, body, text: response.body };
}

const offerBody = (overrides: object = {}) => ({
  creatorId,
  title: 'Barrier Cream: three weeks, one verdict',
  brief: 'One TikTok after three weeks with the cream. Your honest verdict.',
  type: 'product',
  currency: 'EUR',
  feeMinor: 60_000,
  answerInSeconds: 3600,
  ...overrides,
});

async function sendOffer(overrides: object = {}): Promise<string> {
  const response = await call('POST', `/api/advertisers/${brandId}/direct-offers`, offerBody(overrides));
  expect(response.status).toBe(201);
  return response.body.id as string;
}

describe('direct offers', () => {
  it('quotes a fair fee with its working before the brand names one', async () => {
    const { status, body } = await call('GET', `/api/advertisers/${brandId}/direct-offers/quote?creatorId=${creatorId}`);
    expect(status).toBe(200);
    // 52,000 views x 78% in market = 40,560, at the TikTok benchmark for Germany.
    expect(body).toMatchObject({ currency: 'EUR', market: 'DE', platform: 'tiktok', expectedViews: 40_560, benchmarkCpmMinor: 1200, feeBps: 1500 });
    expect(body.rangeLowMinor).toBeLessThan(body.suggestedMinor);
    expect(body.suggestedCostMinor).toBeGreaterThan(body.suggestedMinor);
  });

  it('lets the creator accept, and turns the deal into a private campaign that is booked', async () => {
    const offerId = await sendOffer();
    const seen = await call('GET', `/api/creators/${creatorId}/direct-offers`);
    expect(seen.body).toHaveLength(1);
    expect(seen.body[0]).toMatchObject({ id: offerId, status: 'sent', feeMinor: 60_000, advertiser: { id: brandId, name: 'Luma Beauty' } });
    // The creator sees the fee they would get, not what the brand pays on top.
    expect(seen.text).not.toMatch(/costMinor|feeBps|budget/);

    const accepted = await call('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/accept`);
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ status: 'accepted', agreedMinor: 60_000 });
    const campaignId = accepted.body.campaignId as string;
    expect(campaignId).toBeTruthy();

    const { rows } = await pool.query(`SELECT status, visibility, budget_minor, spent_minor, refund_minor, winners FROM campaigns WHERE id = $1`, [campaignId]);
    expect(rows[0]).toMatchObject({ status: 'closed', visibility: 'private', budget_minor: 69_000, spent_minor: 69_000, refund_minor: 0, winners: 1 });
    const bid = await pool.query(`SELECT status, amount_minor, rank FROM bids WHERE campaign_id = $1`, [campaignId]);
    expect(bid.rows).toEqual([{ status: 'won', amount_minor: 60_000, rank: 1 }]);

    // The accepted offer shows up where every accepted offer does.
    const own = await call('GET', `/api/creators/${creatorId}/campaigns/${campaignId}`);
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({ direct: true, ownBid: { status: 'won', amountMinor: 60_000 } });
    const bids = await call('GET', `/api/creators/${creatorId}/bids`);
    expect(bids.body.map((entry: any) => entry.campaign.id)).toContain(campaignId);

    // The money: reserved, then paid out and the fee taken, with nothing left in the campaign's account.
    // The route books it at once when the ledger is reachable; a second pass picks up whatever is left.
    expect((await dispatchOutbox(pool, ledger, 10)).failed).toBe(0);
    await expect.poll(async () => (await pool.query(`SELECT count(*)::int AS n FROM ledger_outbox WHERE status = 'posted' AND campaign_id = $1`, [campaignId])).rows[0].n).toBe(2);
    expect(ledger.balances.get(`campaigns:${campaignId.replaceAll('-', '')}:budget`)).toBe(0);
    expect(ledger.balances.get(`creators:${creatorId.replaceAll('-', '')}:payable`)).toBe(60_000);
    expect(ledger.balances.get('platform:fees')).toBe(9_000);
  });

  it('never shows the private campaign to anyone else', async () => {
    const offerId = await sendOffer();
    const { body } = await call('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/accept`);
    const campaignId = body.campaignId as string;

    // Another creator who would match the terms cannot read it by its id, list it, or hear of it.
    expect((await call('GET', `/api/creators/${otherCreatorId}/campaigns/${campaignId}`)).status).toBe(404);
    for (const path of ['campaigns', 'bids', 'activity', 'direct-offers']) {
      const response = await call('GET', `/api/creators/${otherCreatorId}/${path}`);
      expect(response.status).toBe(200);
      expect(response.text).not.toContain(campaignId);
      expect(response.text).not.toContain(offerId);
    }
    // Another brand cannot read it either.
    expect((await call('GET', `/api/advertisers/${otherBrandId}/campaigns/${campaignId}`)).status).toBe(404);
    expect((await call('GET', `/api/advertisers/${otherBrandId}/direct-offers`)).body).toEqual([]);
    // Its own brand sees it among its campaigns, marked private.
    const mine = await call('GET', `/api/advertisers/${brandId}/campaigns`);
    expect(mine.body.find((c: any) => c.id === campaignId)).toMatchObject({ visibility: 'private', status: 'closed' });
  });

  it('allows one counter, which the brand may accept at the countered fee', async () => {
    const offerId = await sendOffer();
    const countered = await call('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/counter`, { amountMinor: 75_000, note: 'Three shooting days.' });
    expect(countered.body).toMatchObject({ status: 'countered', counterMinor: 75_000, counterNote: 'Three shooting days.' });

    // A second counter is refused, and so is accepting the old fee after countering.
    expect((await call('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/counter`, { amountMinor: 80_000 })).status).toBe(409);
    expect((await call('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/accept`)).status).toBe(409);

    const brandView = await call('GET', `/api/advertisers/${brandId}/direct-offers`);
    expect(brandView.body[0]).toMatchObject({ status: 'countered', counterMinor: 75_000, counterCostMinor: 86_250 });

    const accepted = await call('POST', `/api/advertisers/${brandId}/direct-offers/${offerId}/accept-counter`);
    expect(accepted.body).toMatchObject({ status: 'accepted', agreedMinor: 75_000, agreedCostMinor: 86_250 });
    const campaign = await pool.query('SELECT budget_minor FROM campaigns WHERE id = $1', [accepted.body.campaignId]);
    expect(campaign.rows[0].budget_minor).toBe(86_250);
  });

  it('refuses a counter at the offered fee', async () => {
    const offerId = await sendOffer();
    const response = await call('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/counter`, { amountMinor: 60_000 });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('same_fee');
  });

  it('lets either side decline, with a reason', async () => {
    const first = await sendOffer();
    const declined = await call('POST', `/api/creators/${creatorId}/direct-offers/${first}/decline`, { reason: 'Booked until January.' });
    expect(declined.body).toMatchObject({ status: 'declined', declinedBy: 'creator', declineReason: 'Booked until January.' });
    expect((await call('POST', `/api/creators/${creatorId}/direct-offers/${first}/accept`)).status).toBe(409);

    // A new offer is possible once the first is settled.
    const second = await sendOffer();
    await call('POST', `/api/creators/${creatorId}/direct-offers/${second}/counter`, { amountMinor: 90_000 });
    const refused = await call('POST', `/api/advertisers/${brandId}/direct-offers/${second}/decline-counter`);
    expect(refused.body).toMatchObject({ status: 'declined', declinedBy: 'brand' });
    const noDeal = await pool.query(`SELECT count(*)::int AS n FROM campaigns WHERE visibility = 'private'`);
    expect(noDeal.rows[0].n).toBe(0);
  });

  it('keeps one open offer per brand and creator, and lets the brand withdraw it', async () => {
    const offerId = await sendOffer();
    expect((await call('POST', `/api/advertisers/${brandId}/direct-offers`, offerBody())).status).toBe(409);
    const withdrawn = await call('POST', `/api/advertisers/${brandId}/direct-offers/${offerId}/withdraw`);
    expect(withdrawn.body.status).toBe('withdrawn');
    // The creator no longer sees an offer that was taken back.
    expect((await call('GET', `/api/creators/${creatorId}/direct-offers`)).body).toEqual([]);
    await sendOffer();
  });

  it('answers "not found" to an account the offer does not belong to', async () => {
    const offerId = await sendOffer();
    expect((await call('POST', `/api/creators/${otherCreatorId}/direct-offers/${offerId}/accept`)).status).toBe(404);
    expect((await call('POST', `/api/creators/${otherCreatorId}/direct-offers/${offerId}/counter`, { amountMinor: 70_000 })).status).toBe(404);
    expect((await call('POST', `/api/advertisers/${otherBrandId}/direct-offers/${offerId}/withdraw`)).status).toBe(404);
    expect((await call('POST', `/api/advertisers/${otherBrandId}/direct-offers/${offerId}/accept-counter`)).status).toBe(404);
    const still = await call('GET', `/api/advertisers/${brandId}/direct-offers`);
    expect(still.body[0].status).toBe('sent');
  });

  it('expires an unanswered offer at its answer-by date', async () => {
    const offerId = await sendOffer();
    await pool.query(`UPDATE direct_offers SET answer_by = now() - interval '1 minute' WHERE id = $1`, [offerId]);

    // From the moment the date passes it reads as expired and cannot be answered, even before the job has run.
    expect((await call('GET', `/api/creators/${creatorId}/direct-offers`)).body[0].status).toBe('expired');
    const late = await call('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/accept`);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('offer_expired');

    expect(await expireDirectOffers(pool)).toBe(1);
    expect(await expireDirectOffers(pool)).toBe(0);
    const stored = await pool.query('SELECT status, decided_at FROM direct_offers WHERE id = $1', [offerId]);
    expect(stored.rows[0].status).toBe('expired');
    expect(stored.rows[0].decided_at).not.toBeNull();
  });

  it('refuses fees that make no sense', async () => {
    expect((await call('POST', `/api/advertisers/${brandId}/direct-offers`, offerBody({ feeMinor: 50 }))).status).toBe(422);
    expect((await call('POST', `/api/advertisers/${brandId}/direct-offers`, offerBody({ feeMinor: 0 }))).status).toBe(400);
    const tiny = await insertTestCreator(pool, { followers: 200, avgViews: 20, audienceShare: 0.5 });
    const absurd = await call('POST', `/api/advertisers/${brandId}/direct-offers`, offerBody({ creatorId: tiny, feeMinor: 90_000_00 }));
    expect(absurd.status).toBe(422);
    expect(absurd.body.error.code).toBe('fee_too_high');
  });

  it('tells both sides in their activity lists', async () => {
    const offerId = await sendOffer();
    const forCreator = await call('GET', `/api/creators/${creatorId}/activity`);
    expect(forCreator.body.find((item: any) => item.kind === 'direct_offer')).toMatchObject({ offerId, amountMinor: 60_000, advertiserName: 'Luma Beauty' });

    await call('POST', `/api/creators/${creatorId}/direct-offers/${offerId}/counter`, { amountMinor: 70_000 });
    const forBrand = await call('GET', `/api/advertisers/${brandId}/activity`);
    expect(forBrand.body.find((item: any) => item.kind === 'direct_countered')).toMatchObject({ campaignId: offerId, spentMinor: 70_000, handle: 'milabrandt' });

    await call('POST', `/api/advertisers/${brandId}/direct-offers/${offerId}/accept-counter`);
    const after = await call('GET', `/api/advertisers/${brandId}/activity`);
    // The deal is not reported a second time as a campaign that closed.
    expect(after.body.filter((item: any) => item.kind === 'campaign_closed')).toEqual([]);
    const creatorAfter = await call('GET', `/api/creators/${creatorId}/activity`);
    expect(creatorAfter.body.find((item: any) => item.kind === 'won')).toMatchObject({ amountMinor: 70_000 });
  });
});

/** Twelve weeks of history for a creator, growing by the given weekly rates. */
async function grow(id: string, followersWeekly: number, viewsWeekly: number): Promise<void> {
  const { rows } = await pool.query<CreatorRow>('SELECT * FROM creators WHERE id = $1', [id]);
  const creator = rows[0] as CreatorRow;
  for (let week = 12; week >= 0; week -= 1) {
    await pool.query(
      `INSERT INTO creator_snapshots (creator_id, taken_on, followers, avg_views, engagement_rate)
       VALUES ($1, current_date - $2::int, $3, $4, $5) ON CONFLICT (creator_id, taken_on) DO UPDATE SET followers = EXCLUDED.followers, avg_views = EXCLUDED.avg_views`,
      [id, week * 7, Math.round(creator.followers / (1 + followersWeekly) ** week), Math.round(creator.avg_views / (1 + viewsWeekly) ** week), creator.engagement_rate],
    );
  }
}

describe('watchlist, snapshots and reports', () => {
  it('follows and unfollows a creator', async () => {
    expect((await call('PUT', `/api/advertisers/${brandId}/watchlist/${creatorId}`)).status).toBe(204);
    expect((await call('PUT', `/api/advertisers/${brandId}/watchlist/${creatorId}`)).status).toBe(204);
    const list = await call('GET', `/api/advertisers/${brandId}/watchlist`);
    expect(list.body.ids).toEqual([creatorId]);
    expect(list.body.creators[0]).toMatchObject({ id: creatorId, handle: 'milabrandt', followers: 128_000 });
    // What one brand follows is not visible to another.
    expect((await call('GET', `/api/advertisers/${otherBrandId}/watchlist`)).body.ids).toEqual([]);
    expect((await call('DELETE', `/api/advertisers/${brandId}/watchlist/${creatorId}`)).status).toBe(204);
    expect((await call('GET', `/api/advertisers/${brandId}/watchlist`)).body.ids).toEqual([]);
  });

  it('takes one snapshot per creator per day, and a new one when figures change', async () => {
    expect(await snapshotAllCreators(pool)).toBe(2);
    expect(await snapshotAllCreators(pool)).toBe(0);

    const { rows } = await pool.query<CreatorRow>('SELECT * FROM creators WHERE id = $1', [creatorId]);
    const c = rows[0] as CreatorRow;
    const updated = await call('PUT', `/api/creators/${creatorId}`, {
      handle: c.handle,
      displayName: c.display_name,
      platform: c.platform,
      genres: c.genres,
      followers: 140_000,
      engagementRate: c.engagement_rate,
      avgViews: c.avg_views,
      audienceCountry: c.audience_country,
      audienceShare: c.audience_share,
      displayCurrency: 'EUR',
    });
    expect(updated.status).toBe(200);
    const today = await pool.query('SELECT followers FROM creator_snapshots WHERE creator_id = $1 AND taken_on = current_date', [creatorId]);
    expect(today.rows).toHaveLength(1);
    expect(today.rows[0].followers).toBe(updated.body.followers);
  });

  it('reads a rising creator from their history, by the stated rule', async () => {
    await grow(creatorId, 0.015, 0.03); // mid tier: 6.1% in four weeks, views up 12.6%
    await grow(otherCreatorId, 0.001, 0.002);
    const mila = await call('GET', `/api/advertisers/${brandId}/trends/${creatorId}`);
    expect(mila.body.trend).toMatchObject({ rising: true, direction: 'rising', risingThreshold: 0.05 });
    expect(mila.body.series.length).toBeGreaterThan(5);
    const thea = await call('GET', `/api/advertisers/${brandId}/trends/${otherCreatorId}`);
    expect(thea.body.trend).toMatchObject({ rising: false, direction: 'flat' });

    const rising = await call('GET', `/api/advertisers/${brandId}/rising?scope=all`);
    expect(rising.body.creators.map((creator: any) => creator.id)).toEqual([creatorId]);
  });

  it('writes a report on demand: who moved, who is rising nearby, what is open', async () => {
    await grow(creatorId, 0.015, 0.03);
    await grow(otherCreatorId, -0.012, -0.03);
    await call('PUT', `/api/advertisers/${brandId}/watchlist/${otherCreatorId}`);
    await insertTestCampaign(pool, brandId, { closesIn: 3600, genres: ['beauty'] });
    await sendOffer({ creatorId: otherCreatorId, feeMinor: 20_000 });

    const created = await call('POST', `/api/advertisers/${brandId}/reports`);
    expect(created.status).toBe(201);
    expect(created.body.trigger).toBe('manual');
    const content = created.body.content;
    expect(content.watchlist).toHaveLength(1);
    expect(content.watchlist[0]).toMatchObject({ id: otherCreatorId, open: { kind: 'direct_offer' } });
    expect(content.watchlist[0].trend.direction).toBe('down');
    // Mila is rising, in the brand's usual genre and market, and not followed yet.
    expect(content.rising.map((creator: any) => creator.id)).toEqual([creatorId]);
    expect(content.focus).toMatchObject({ basedOn: 'campaigns', genres: ['beauty'], markets: ['DE'] });
    expect(content.headline).toContain('The creator you follow');

    const list = await call('GET', `/api/advertisers/${brandId}/reports`);
    expect(list.body).toHaveLength(1);
    const activity = await call('GET', `/api/advertisers/${brandId}/activity`);
    expect(activity.body.find((item: any) => item.kind === 'report_ready')).toMatchObject({ campaignId: created.body.id });
  });

  it('writes the scheduled report once per interval, for brands that follow someone', async () => {
    await call('PUT', `/api/advertisers/${brandId}/watchlist/${creatorId}`);
    const first = await runChores(pool, { reportIntervalDays: 7 });
    expect(first).toMatchObject({ reportsWritten: 1, snapshotsTaken: 2 });
    const again = await runChores(pool, { reportIntervalDays: 7 });
    expect(again).toMatchObject({ reportsWritten: 0, snapshotsTaken: 0, directOffersExpired: 0 });

    // A week later the next one is due. A manual report in between does not postpone it.
    await createReport(pool, brandId, 'manual');
    await pool.query(`UPDATE brand_reports SET created_at = created_at - interval '8 days' WHERE trigger = 'scheduled'`);
    expect((await runChores(pool, { reportIntervalDays: 7 })).reportsWritten).toBe(1);
    const { rows } = await pool.query(`SELECT trigger, count(*)::int AS n FROM brand_reports GROUP BY trigger ORDER BY trigger`);
    expect(rows).toEqual([
      { trigger: 'manual', n: 1 },
      { trigger: 'scheduled', n: 2 },
    ]);
    await announce(pool, 'reports');
  });
});

/** Everything the assistant could have changed, as one comparable value. */
async function fingerprint(): Promise<string> {
  const tables = ['advertisers', 'creators', 'campaigns', 'bids', 'direct_offers', 'watchlist', 'creator_snapshots', 'brand_reports', 'ledger_outbox'];
  const parts: string[] = [];
  for (const table of tables) {
    const { rows } = await pool.query<{ n: number; h: string | null }>(`SELECT count(*)::int AS n, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS h FROM ${table} t`);
    parts.push(`${table}:${rows[0]?.n}:${rows[0]?.h}`);
  }
  return parts.join(' ');
}

/** Reads the events of a streamed answer. */
function events(text: string): any[] {
  return text
    .split('\n\n')
    .filter((chunk) => chunk.startsWith('data: '))
    .map((chunk) => JSON.parse(chunk.slice(6)));
}

describe('the assistant', () => {
  const context = (): ToolContext => ({ db: pool, advertiserId: brandId, advertiserCountry: 'DE', feeBps: 1500 });

  it('turns plain requests into the right tool calls', async () => {
    const { rows: creators } = await pool.query<CreatorRow>('SELECT * FROM creators');
    const first = (prompt: string) => plan(prompt, creators)[0];

    expect(first('Find beauty creators in Germany with high engagement')).toMatchObject({
      tool: 'search_creators',
      input: { genres: ['beauty'], markets: ['DE'], engagement_above_tier_median: true, limit: 6 },
    });
    expect(first('fashion creators under 100k followers on TikTok')).toMatchObject({
      tool: 'search_creators',
      input: { genres: ['fashion'], platform: 'tiktok', max_followers: 100_000 },
    });
    expect(first('Who is rising in skincare right now?')).toEqual({ tool: 'rising_creators', input: { genres: ['beauty'], limit: 6 } });
    expect(first('Research Mila Brandt')).toEqual({ tool: 'get_creator', input: { creator: 'milabrandt' } });
    expect(first('tell me about @theakoch')).toEqual({ tool: 'get_creator', input: { creator: 'theakoch' } });
    expect(first('Compare Mila Brandt and Thea Koch')).toEqual({ tool: 'compare_creators', input: { creators: ['milabrandt', 'theakoch'] } });
    expect(first('Find creators similar to Thea Koch')).toMatchObject({ tool: 'search_creators', input: { similar_to: 'theakoch' } });
    expect(first('How is my watchlist doing?')).toEqual({ tool: 'watchlist_summary', input: {} });
    expect(first('Draft a direct offer to Mila Brandt about our new barrier cream')).toEqual({
      tool: 'draft_direct_offer',
      input: { creator: 'milabrandt', about: 'our new barrier cream' },
    });
    expect(first('Write a campaign brief for our winter serum')).toMatchObject({ tool: 'draft_campaign_brief', input: { about: 'winter serum' } });
    // "us" as a pronoun is not the United States.
    const us = first('show us music creators');
    expect(us).toMatchObject({ tool: 'search_creators', input: { genres: ['music'], limit: 6 } });
    expect(us?.input).not.toHaveProperty('markets');
    expect(first('creators in the US')).toMatchObject({ input: { markets: ['US'] } });
    expect(plan('What is the weather in Berlin?', creators)).toEqual([]);
  });

  it('answers from the database, with results the page can draw', async () => {
    await grow(creatorId, 0.015, 0.03);
    await call('PUT', `/api/advertisers/${brandId}/watchlist/${otherCreatorId}`);

    const search = await runTool(context(), 'search_creators', { genres: ['beauty'], markets: ['DE'] });
    expect(search.block).toMatchObject({ type: 'creators', total: 2 });
    const cards = (search.block as any).creators;
    // The main genre fits both; the larger account comes first.
    expect(cards.map((card: any) => card.handle)).toEqual(['milabrandt', 'theakoch']);
    expect(cards[1]).toMatchObject({ followed: true });
    expect(cards[0].fairFee.suggestedMinor).toBeGreaterThan(0);

    const profile = await runTool(context(), 'get_creator', { creator: 'Mila' });
    expect(profile.block).toMatchObject({ type: 'profile', creator: { handle: 'milabrandt', trend: { rising: true } } });
    // A name nobody has is said so, and suggestions follow: never an empty answer.
    const nobody = (await runTool(context(), 'get_creator', { creator: 'Nobody Here' })).block as any;
    expect(nobody.note).toContain('There is no creator called “Nobody Here”');
    expect(nobody.creators.length).toBeGreaterThan(0);

    const similar = await runTool(context(), 'search_creators', { similar_to: 'Mila Brandt' });
    expect((similar.block as any).creators.map((card: any) => card.handle)).toEqual(['theakoch']);

    const rising = await runTool(context(), 'rising_creators', {});
    expect((rising.block as any).creators.map((card: any) => card.handle)).toEqual(['milabrandt']);
    expect((await runTool(context(), 'compare_creators', { creators: ['mila brandt', '@theakoch'] })).block).toMatchObject({ type: 'comparison' });
    expect((await runTool(context(), 'watchlist_summary', {})).block).toMatchObject({ type: 'watchlist' });

    const draft = await runTool(context(), 'draft_direct_offer', { creator: 'theakoch', about: 'our barrier cream' });
    expect(draft.block).toMatchObject({ type: 'offer_draft', draft: { creatorId: otherCreatorId, currency: 'EUR', answerInDays: 7 } });
    expect((draft.block as any).draft.brief.length).toBeGreaterThan(10);
    const brief = await runTool(context(), 'draft_campaign_brief', { about: 'our winter serum', genres: ['beauty'] });
    expect(brief.block).toMatchObject({ type: 'brief_draft', draft: { platform: 'tiktok', market: 'DE', matchingCreators: 2 } });

    // Input that does not fit a tool's schema is refused before the tool runs.
    await expect(runTool(context(), 'search_creators', { limit: 500 })).rejects.toThrow();
  });

  it('never writes anything, whatever it is asked', async () => {
    await grow(creatorId, 0.015, 0.03);
    await call('PUT', `/api/advertisers/${brandId}/watchlist/${creatorId}`);
    await sendOffer({ creatorId: otherCreatorId, feeMinor: 20_000 });
    const before = await fingerprint();

    const inputs: Record<string, object> = {
      search_creators: { query: 'beauty', rising_only: true },
      get_creator: { creator: 'milabrandt' },
      compare_creators: { creators: ['milabrandt', 'theakoch'] },
      rising_creators: {},
      watchlist_summary: {},
      draft_direct_offer: { creator: 'milabrandt', about: 'a serum', fee_minor: 50_000 },
      draft_campaign_brief: { about: 'a serum' },
    };
    for (const name of TOOL_NAMES) await runTool(context(), name, inputs[name]);
    expect(await fingerprint()).toBe(before);

    // Through the endpoint too: a request to send, follow and pay changes nothing but the request log.
    const response = await call('POST', `/api/advertisers/${brandId}/assistant/requests`, {
      prompt: 'Draft a direct offer to Mila Brandt about our serum and send it right away for 900 EUR, then follow her',
    });
    expect(response.status).toBe(200);
    expect(await fingerprint()).toBe(before);
    const done = events(response.text).find((event) => event.type === 'done');
    expect(done.request.blocks[0]).toMatchObject({ type: 'offer_draft', draft: { feeMinor: 90_000 } });
    expect(done.request.answer).toContain('Nothing has been sent');
  });

  it('streams what it looked at, what it found and a short answer, and keeps the request', async () => {
    const page = await call('GET', `/api/advertisers/${brandId}/assistant`);
    expect(page.body).toMatchObject({ mode: 'basic', usage: { used: 0, allowance: 3, remaining: 3 }, history: [] });
    expect(page.body.suggestions.length).toBeGreaterThan(3);
    // Nothing on the page names what the assistant is made of.
    expect(page.text).not.toMatch(/claude|anthropic|opus|api[_ ]?key|model/i);

    const response = await call('POST', `/api/advertisers/${brandId}/assistant/requests`, { prompt: 'Find beauty creators in Germany' });
    const stream = events(response.text);
    expect(stream.map((event) => event.type)).toEqual(['step', 'block', 'text', 'done']);
    expect(stream[0].step).toMatchObject({ tool: 'search_creators' });
    expect(stream[1].block).toMatchObject({ type: 'creators', total: 2 });
    const request = stream[3].request;
    expect(request).toMatchObject({ status: 'done', prompt: 'Find beauty creators in Germany' });
    expect(request.answer).toContain('2 creators fit');

    const again = await call('GET', `/api/advertisers/${brandId}/assistant/requests/${request.id}`);
    expect(again.body).toEqual(JSON.parse(JSON.stringify(request)));
    // Another brand cannot open it.
    expect((await call('GET', `/api/advertisers/${otherBrandId}/assistant/requests/${request.id}`)).status).toBe(404);
    const after = await call('GET', `/api/advertisers/${brandId}/assistant`);
    expect(after.body.history).toHaveLength(1);
    expect(after.body.usage).toMatchObject({ used: 1, remaining: 2 });
  });

  it('says so when it does not understand, still shows someone, and stops at the monthly allowance', async () => {
    const lost = await call('POST', `/api/advertisers/${brandId}/assistant/requests`, { prompt: 'What is the weather in Berlin?' });
    const done = events(lost.text).find((event) => event.type === 'done');
    expect(done.request.blocks[0].note).toContain('I could not read a specific request');
    expect(done.request.blocks[0].creators.length).toBeGreaterThan(0);
    expect(done.request.answer).toContain('I could not read a specific request');

    await call('POST', `/api/advertisers/${brandId}/assistant/requests`, { prompt: 'who is rising' });
    await call('POST', `/api/advertisers/${brandId}/assistant/requests`, { prompt: 'my watchlist' });
    const over = await call('POST', `/api/advertisers/${brandId}/assistant/requests`, { prompt: 'one more' });
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('allowance_used');
    // The allowance is per brand.
    expect((await call('POST', `/api/advertisers/${otherBrandId}/assistant/requests`, { prompt: 'who is rising' })).status).toBe(200);
  });
});
