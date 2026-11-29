import type { Pool } from '@bidbrief/infra';
import { refundClosedCampaigns } from '@bidbrief/infra';
import { createTestPool, FakeLedger, insertTestAdvertiser, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { FakePaymentProvider } from '@bidbrief/infra/testing-payments';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';

let pool: Pool;
let app: App;
let provider: FakePaymentProvider;
let brandId: string;
let creatorId: string;

beforeAll(async () => {
  pool = await createTestPool();
});
afterAll(async () => {
  await pool.end();
});

async function start(options: { demoAccess?: boolean; geoHeader?: string | null } = {}): Promise<void> {
  provider = new FakePaymentProvider();
  app = await buildApp({ pool, ledger: new FakeLedger(), feeBps: 1500, payments: provider, demoAccess: options.demoAccess ?? true, geoHeader: options.geoHeader ?? null });
}

beforeEach(async () => {
  await resetData(pool);
  await start();
  brandId = await insertTestAdvertiser(pool, 'Luma Beauty');
  creatorId = await insertTestCreator(pool);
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
  budgetMinor: 500_000,
  targetCpmMinor: 1500,
  maxCpmMinor: 1800,
  minCreators: 4,
  closesInSeconds: 3600,
};

async function call(method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, headers: Record<string, string> = {}) {
  const response = await app.fastify.inject({ method, url, payload: payload as object | undefined, headers });
  return { status: response.statusCode, body: response.body ? response.json() : null };
}

async function publish(): Promise<string> {
  const reply = await call('POST', `/api/advertisers/${brandId}/campaigns`, campaignBody);
  expect(reply.status).toBe(201);
  expect(reply.body.status).toBe('unpaid');
  return reply.body.id as string;
}

const payment = (campaignId: string) => call('GET', `/api/advertisers/${brandId}/campaigns/${campaignId}/payment`);

async function webhook(intentId: string, eventId?: string, signature?: string) {
  const message = provider.webhook(intentId, eventId);
  const response = await app.fastify.inject({
    method: 'POST',
    url: '/api/webhooks/payments',
    payload: message.body,
    headers: { 'content-type': 'application/json', 'paysim-signature': signature ?? message.signature },
  });
  return { status: response.statusCode, body: response.json() };
}

const campaignStatus = async (id: string) => (await pool.query<{ status: string }>('SELECT status FROM campaigns WHERE id = $1', [id])).rows[0]?.status;
const outbox = async (id: string) => (await pool.query<{ kind: string }>('SELECT kind FROM ledger_outbox WHERE campaign_id = $1', [id])).rows.map((row) => row.kind);

describe('paying for a campaign', () => {
  it('holds a published campaign back until it is paid', async () => {
    const id = await publish();
    expect(await campaignStatus(id)).toBe('unpaid');
    expect(await outbox(id)).toEqual([]);

    // Creators cannot see it, by list or by address, and cannot make an offer on it.
    expect((await call('GET', `/api/creators/${creatorId}/campaigns`)).body).toEqual([]);
    expect((await call('GET', `/api/creators/${creatorId}/campaigns/${id}`)).status).toBe(404);
    expect((await call('PUT', `/api/creators/${creatorId}/bids/${id}`, { amountMinor: 40_000 })).status).toBe(404);

    const view = (await payment(id)).body;
    expect(view).toMatchObject({ status: 'requires_payment', netMinor: 500_000, vatMinor: 95_000, totalMinor: 595_000, vatRateBps: 1900, needsConfirmation: false });
    expect(view.tax).toMatchObject({ treatment: 'domestic', country: 'DE' });
    expect(view.intent.clientSecret).toBeTruthy();
    expect(provider.intents.get(view.intent.id)?.amountMinor).toBe(595_000);
  });

  it('opens the campaign when the provider reports success, and starts the bidding time then', async () => {
    const id = await publish();
    await pool.query(`UPDATE campaigns SET bidding_deadline = now() - interval '1 day' WHERE id = $1`, [id]);
    const intentId = (await payment(id)).body.intent.id as string;

    provider.pay(intentId, '4242 4242 4242 4242');
    expect((await webhook(intentId)).body).toEqual({ received: true, duplicate: false });

    expect(await campaignStatus(id)).toBe('open');
    expect(await outbox(id)).toEqual(['reserve']);
    const left = await pool.query<{ seconds: number }>('SELECT extract(epoch FROM bidding_deadline - now())::float8 AS seconds FROM campaigns WHERE id = $1', [id]);
    expect(left.rows[0]?.seconds).toBeGreaterThan(3500);

    const view = (await payment(id)).body;
    expect(view).toMatchObject({ status: 'succeeded', card: { brand: 'visa', last4: '4242' }, intent: null, demoSkipped: false });
    expect(view.invoice.totalMinor).toBe(595_000);
    expect(view.invoice.lines).toHaveLength(2);
    expect((await call('GET', `/api/creators/${creatorId}/campaigns`)).body).toHaveLength(1);
  });

  it('handles the same webhook twice, and two different webhooks for one payment, once', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;
    provider.pay(intentId, '4242424242424242');

    expect((await webhook(intentId, 'evt_1')).body.duplicate).toBe(false);
    expect((await webhook(intentId, 'evt_1')).body.duplicate).toBe(true);
    expect((await webhook(intentId, 'evt_2')).status).toBe(200);
    expect(await outbox(id)).toEqual(['reserve']);
  });

  it('refuses a webhook with a bad signature', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;
    provider.pay(intentId, '4242424242424242');
    const reply = await webhook(intentId, undefined, 'forged');
    expect(reply.status).toBe(400);
    expect(reply.body.error.code).toBe('bad_signature');
    expect(await campaignStatus(id)).toBe('unpaid');
  });

  it('shows a declined card with its reason and lets the brand try again', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;

    provider.pay(intentId, '4000 0000 0000 0002');
    await webhook(intentId);
    let view = (await payment(id)).body;
    expect(view).toMatchObject({ status: 'failed', failure: { code: 'card_declined' } });
    expect(view.intent.id).toBe(intentId);
    expect(await campaignStatus(id)).toBe('unpaid');

    provider.pay(intentId, '4000 0000 0000 9995');
    await webhook(intentId);
    expect((await payment(id)).body.failure.code).toBe('insufficient_funds');

    provider.pay(intentId, '4242 4242 4242 4242');
    await webhook(intentId);
    view = (await payment(id)).body;
    expect(view).toMatchObject({ status: 'succeeded', failure: null });
    expect(await campaignStatus(id)).toBe('open');
  });

  it('waits for the bank when a card needs a confirmation step', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;

    provider.pay(intentId, '4000 0027 6000 3184');
    await webhook(intentId);
    expect((await payment(id)).body.status).toBe('requires_action');
    expect(await campaignStatus(id)).toBe('unpaid');

    provider.authorize(intentId, true);
    await webhook(intentId);
    expect((await payment(id)).body.status).toBe('succeeded');
    expect(await campaignStatus(id)).toBe('open');
  });

  it('catches up from the provider when a webhook never arrived', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;
    provider.pay(intentId, '4242424242424242');
    // No webhook. The brand's page asks, and the server asks the provider.
    expect((await payment(id)).body.status).toBe('succeeded');
    expect(await campaignStatus(id)).toBe('open');
    expect(await outbox(id)).toEqual(['reserve']);
  });

  it('does not open a campaign for less than is due', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;
    provider.pay(intentId, '4242424242424242');
    (provider.intents.get(intentId) as { amountMinor: number }).amountMinor = 100;
    expect((await webhook(intentId)).status).toBe(409);
    expect(await campaignStatus(id)).toBe('unpaid');
  });

  it('skips the payment in demo mode only, and says so on the payment', async () => {
    const id = await publish();
    const skipped = await call('POST', `/api/advertisers/${brandId}/campaigns/${id}/payment/skip`);
    expect(skipped.status).toBe(200);
    expect(skipped.body).toMatchObject({ status: 'succeeded', demoSkipped: true });
    expect(await campaignStatus(id)).toBe('open');

    await start({ demoAccess: false });
    const second = await publish();
    expect((await call('POST', `/api/advertisers/${brandId}/campaigns/${second}/payment/skip`)).status).toBe(404);
    expect(await campaignStatus(second)).toBe('unpaid');
  });

  it('keeps a campaign unpaid when the provider is down, and recovers when it is back', async () => {
    provider.down = true;
    const id = await publish();
    expect((await payment(id)).body.intent).toBeNull();
    provider.down = false;
    const quoted = await call('POST', `/api/advertisers/${brandId}/campaigns/${id}/payment/quote`, { device: { timeZone: 'Europe/Berlin', locale: 'de-DE' } });
    expect(quoted.body.intent.id).toBeTruthy();
  });

  it('opens at once when no payment provider is configured', async () => {
    app = await buildApp({ pool, ledger: new FakeLedger(), feeBps: 1500 });
    const reply = await call('POST', `/api/advertisers/${brandId}/campaigns`, campaignBody);
    expect(reply.body.status).toBe('open');
    expect(await outbox(reply.body.id)).toEqual(['reserve']);
    expect((await payment(reply.body.id)).body).toMatchObject({ provider: 'none', status: 'succeeded' });
  });

  it('refunds unused budget with its share of VAT, once', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;
    provider.pay(intentId, '4242424242424242');
    await webhook(intentId);
    await pool.query(
      `UPDATE campaigns SET status = 'closed', closed_at = now(), spent_minor = 300000, payout_minor = 260000, fee_minor = 40000,
              refund_minor = 200000, winners = 2, expected_views = 100000 WHERE id = $1`,
      [id],
    );

    expect(await refundClosedCampaigns(pool, provider)).toEqual({ refunded: 1, failed: 0 });
    expect(await refundClosedCampaigns(pool, provider)).toEqual({ refunded: 0, failed: 0 });
    expect(provider.refunds).toEqual([{ id: 're_1', intentId, amountMinor: 238_000 }]);
    expect((await payment(id)).body.refund).toMatchObject({ netMinor: 200_000, vatMinor: 38_000, status: 'succeeded' });
  });

  it('sends a refund once when two runs overlap', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;
    provider.pay(intentId, '4242424242424242');
    await webhook(intentId);
    await pool.query(
      `UPDATE campaigns SET status = 'closed', closed_at = now(), spent_minor = 400000, payout_minor = 350000, fee_minor = 50000,
              refund_minor = 100000, winners = 2, expected_views = 100000 WHERE id = $1`,
      [id],
    );
    let calls = 0;
    const send = provider.refund.bind(provider);
    provider.refund = async (input) => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 150));
      return send(input);
    };

    const runs = await Promise.all([1, 2, 3, 4].map(() => refundClosedCampaigns(pool, provider)));

    expect(calls).toBe(1);
    expect(runs.reduce((sum, run) => sum + run.refunded, 0)).toBe(1);
    expect((await pool.query('SELECT attempts, status FROM payment_refunds')).rows).toEqual([{ attempts: 1, status: 'succeeded' }]);
  });

  it('tries a failed refund again', async () => {
    const id = await publish();
    const intentId = (await payment(id)).body.intent.id as string;
    provider.pay(intentId, '4242424242424242');
    await webhook(intentId);
    await pool.query(
      `UPDATE campaigns SET status = 'closed', closed_at = now(), spent_minor = 400000, payout_minor = 350000, fee_minor = 50000,
              refund_minor = 100000, winners = 2, expected_views = 100000 WHERE id = $1`,
      [id],
    );
    provider.down = true;
    expect(await refundClosedCampaigns(pool, provider)).toEqual({ refunded: 0, failed: 1 });
    provider.down = false;
    expect(await refundClosedCampaigns(pool, provider)).toEqual({ refunded: 1, failed: 0 });
  });
});

describe('tax and where the customer is', () => {
  const billing = (body: unknown) => call('PUT', `/api/advertisers/${brandId}/billing`, body);

  it('checks the shape of a VAT id against the billing country', async () => {
    const bad = await billing({ billingCountry: 'DE', vatId: 'FR40123456789', companyName: 'Luma GmbH' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].field).toBe('vatId');
    const good = await billing({ billingCountry: 'DE', vatId: 'de 811 234 567', companyName: 'Luma GmbH' });
    expect(good.body).toMatchObject({ billingCountry: 'DE', vatId: 'DE811234567', companyName: 'Luma GmbH' });
    expect((await billing({ billingCountry: 'US', vatId: '12-3456789' })).status).toBe(400);
  });

  it('charges by the billing details: reverse charge with a French VAT id, nothing outside the EU', async () => {
    await billing({ billingCountry: 'FR', vatId: 'FR40123456789' });
    let id = await publish();
    expect((await payment(id)).body).toMatchObject({ vatMinor: 0, totalMinor: 500_000, tax: { treatment: 'eu_reverse_charge', country: 'FR' } });

    await billing({ billingCountry: 'FR', vatId: null });
    id = await publish();
    expect((await payment(id)).body).toMatchObject({ vatMinor: 95_000, tax: { treatment: 'domestic' } });

    await billing({ billingCountry: 'US' });
    id = await publish();
    expect((await payment(id)).body).toMatchObject({ vatMinor: 0, tax: { treatment: 'outside_scope', country: 'US' } });
  });

  it('records the evidence, and rests on the profile when the network says nothing', async () => {
    const id = await publish();
    const quoted = await call('POST', `/api/advertisers/${brandId}/campaigns/${id}/payment/quote`, { device: { timeZone: 'Europe/Berlin', locale: 'de-DE' } });
    expect(quoted.body.evidence.confidence).toBe('profile_only');
    expect(quoted.body.evidence.signals.map((signal: { source: string; country: string | null }) => [signal.source, signal.country])).toEqual([
      ['profile', 'DE'],
      ['ip', null],
      ['device', 'DE'],
    ]);
  });

  it('asks the brand to confirm when the network names another country, and charges by the answer', async () => {
    await billing({ billingCountry: 'DE', vatId: 'DE811234567' });
    const id = await publish();
    const url = `/api/advertisers/${brandId}/campaigns/${id}/payment/quote`;
    const first = (await payment(id)).body.intent.id as string;

    const conflict = await call('POST', url, { simulateIpCountry: 'US' });
    expect(conflict.body).toMatchObject({ needsConfirmation: true, evidence: { confidence: 'conflict' } });
    expect(conflict.body.countryChoices.map((choice: { country: string }) => choice.country)).toEqual(['DE', 'US']);
    // Not payable while the country is in question, even with the demo shortcut.
    expect((await call('POST', `/api/advertisers/${brandId}/campaigns/${id}/payment/skip`)).status).toBe(409);

    const us = await call('POST', url, { simulateIpCountry: 'US', confirmedCountry: 'US' });
    expect(us.body).toMatchObject({ needsConfirmation: false, vatMinor: 0, totalMinor: 500_000, tax: { country: 'US', treatment: 'outside_scope' } });
    expect(us.body.evidence.confirmedCountry).toBe('US');
    expect(provider.intents.get(first)?.amountMinor).toBe(500_000);

    const de = await call('POST', url, { simulateIpCountry: 'US', confirmedCountry: 'DE' });
    expect(de.body).toMatchObject({ vatMinor: 95_000, totalMinor: 595_000, tax: { country: 'DE' } });
    expect(provider.intents.get(first)?.amountMinor).toBe(595_000);
  });

  it('reads the network country from a trusted header only', async () => {
    const id = await publish();
    const url = `/api/advertisers/${brandId}/campaigns/${id}/payment/quote`;
    expect((await call('POST', url, {}, { 'cf-ipcountry': 'FR' })).body.evidence.confidence).toBe('profile_only');

    await start({ geoHeader: 'cf-ipcountry' });
    expect((await call('POST', url, {}, { 'cf-ipcountry': 'FR' })).body.evidence.confidence).toBe('conflict');
    expect((await call('POST', url, {}, { 'cf-ipcountry': 'DE' })).body.evidence.confidence).toBe('confirmed');
  });

  it('does not let a tester simulate a country when demo access is off', async () => {
    await start({ demoAccess: false });
    const id = await publish();
    const quoted = await call('POST', `/api/advertisers/${brandId}/campaigns/${id}/payment/quote`, { simulateIpCountry: 'US' });
    expect(quoted.body.evidence.confidence).toBe('profile_only');
  });

  it('keeps a creator tax country and says what a payout invoice would carry', async () => {
    const url = `/api/creators/${creatorId}/tax`;
    expect((await call('GET', url)).body).toMatchObject({ taxCountry: 'DE', confirmed: false, vatRegistered: false, payoutTax: { treatment: 'not_registered', rateBps: 0 } });

    const saved = await call('PUT', url, { taxCountry: 'DE', vatRegistered: true });
    expect(saved.body).toMatchObject({ confirmed: true, payoutTax: { treatment: 'domestic', rateBps: 1900 } });

    const conflict = await call('PUT', url, { taxCountry: 'DE', vatRegistered: true, simulateIpCountry: 'FR' });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('location_conflict');

    const moved = await call('PUT', url, { taxCountry: 'DE', vatRegistered: true, simulateIpCountry: 'FR', confirmedCountry: 'FR' });
    expect(moved.body).toMatchObject({ taxCountry: 'FR', payoutTax: { treatment: 'eu_reverse_charge', rateBps: 0 } });
  });
});
