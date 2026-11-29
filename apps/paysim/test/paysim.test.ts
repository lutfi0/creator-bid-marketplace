import { verifyWebhook } from '@bidbrief/infra/webhook';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPaysim } from '../src/app';

const KEY = { authorization: 'Bearer sk_test' };
const card = (number: string) => ({ number, exp: '12/40', cvc: '123', name: 'Test Buyer' });

let app: ReturnType<typeof buildPaysim>;
let delivered: { body: string; signature: string }[];

beforeEach(() => {
  delivered = [];
  app = buildPaysim({
    apiKey: 'sk_test',
    webhookUrl: 'http://app.test/webhook',
    webhookSecret: 'whsec_test',
    webhookDelayMs: 0,
    deliver: async (_url, body, signature) => {
      delivered.push({ body, signature });
      return true;
    },
  });
});
afterEach(async () => {
  await app.close();
});

async function create(amount = 595_000, key?: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/payment_intents',
    headers: { ...KEY, ...(key ? { 'idempotency-key': key } : {}) },
    payload: { amount, currency: 'eur', metadata: { campaignId: 'c1' } },
  });
  return response.json() as { id: string; client_secret: string; status: string; amount: number };
}

const confirm = (intent: { id: string; client_secret: string }, number: string, extra: Record<string, unknown> = {}) =>
  app.inject({ method: 'POST', url: `/v1/payment_intents/${intent.id}/confirm`, payload: { client_secret: intent.client_secret, card: card(number), ...extra } });

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('the simulated payment provider', () => {
  it('needs the secret key to create an intent', async () => {
    const response = await app.inject({ method: 'POST', url: '/v1/payment_intents', payload: { amount: 100, currency: 'EUR' } });
    expect(response.statusCode).toBe(401);
  });

  it('creates an intent once per idempotency key', async () => {
    const first = await create(1000, 'campaign:1');
    const second = await create(1000, 'campaign:1');
    expect(second.id).toBe(first.id);
    expect(first).toMatchObject({ status: 'requires_payment_method', amount: 1000 });
  });

  it('pays with the success card and reports it with a signed webhook', async () => {
    const intent = await create();
    const response = await confirm(intent, '4242 4242 4242 4242');
    expect(response.json()).toMatchObject({ status: 'succeeded', card: { brand: 'visa', last4: '4242' } });
    expect(response.json()).not.toHaveProperty('metadata');

    await settle();
    expect(delivered).toHaveLength(1);
    const { body, signature } = delivered[0] as { body: string; signature: string };
    expect(verifyWebhook(body, signature, 'whsec_test')).toBe(true);
    expect(verifyWebhook(body, signature, 'another-secret')).toBe(false);
    expect(verifyWebhook(body.replace('595000', '1'), signature, 'whsec_test')).toBe(false);
    expect(JSON.parse(body)).toMatchObject({ type: 'payment_intent.succeeded', data: { object: { id: intent.id, metadata: { campaignId: 'c1' } } } });
  });

  it('declines the decline cards with a reason and can be tried again', async () => {
    const intent = await create();
    expect((await confirm(intent, '4000000000000002')).json()).toMatchObject({ status: 'requires_payment_method', last_payment_error: { code: 'card_declined' } });
    expect((await confirm(intent, '4000000000009995')).json()).toMatchObject({ last_payment_error: { code: 'insufficient_funds' } });
    expect((await confirm(intent, '4242424242424242')).json()).toMatchObject({ status: 'succeeded', last_payment_error: null });
  });

  it('refuses a card it cannot read before asking any bank', async () => {
    const intent = await create();
    const bad = await confirm(intent, '4242424242424241');
    expect(bad.statusCode).toBe(402);
    expect(bad.json()).toMatchObject({ error: { code: 'incorrect_number' } });
    const expired = await app.inject({
      method: 'POST',
      url: `/v1/payment_intents/${intent.id}/confirm`,
      payload: { client_secret: intent.client_secret, card: { number: '4242424242424242', exp: '01/20', cvc: '123', name: 'Test Buyer' } },
    });
    expect(expired.json()).toMatchObject({ error: { code: 'expired_card' } });
  });

  it('does not accept a card without the client secret of that payment', async () => {
    const intent = await create();
    const other = await create();
    const response = await confirm({ id: intent.id, client_secret: other.client_secret }, '4242424242424242');
    expect(response.statusCode).toBe(401);
  });

  it('sends the confirmation card to a bank page, where it is approved or refused', async () => {
    const intent = await create();
    const response = await confirm(intent, '4000002760003184', { return_url: '/advertiser/a/campaigns/c/pay' });
    const body = response.json() as { status: string; next_action: { url: string } };
    expect(body.status).toBe('requires_action');

    const page = await app.inject({ method: 'GET', url: `/${body.next_action.url}` });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Simulated bank');

    const approved = await app.inject({
      method: 'POST',
      url: `/v1/payment_intents/${intent.id}/authorize`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: `client_secret=${intent.client_secret}&decision=approve&return_url=${encodeURIComponent('/advertiser/a/campaigns/c/pay')}`,
    });
    expect(approved.statusCode).toBe(303);
    expect(approved.headers.location).toBe('/advertiser/a/campaigns/c/pay');
    const after = await app.inject({ method: 'GET', url: `/v1/payment_intents/${intent.id}`, headers: KEY });
    expect(after.json()).toMatchObject({ status: 'succeeded' });
  });

  it('never redirects to another site', async () => {
    const intent = await create();
    await confirm(intent, '4000002760003184');
    const response = await app.inject({
      method: 'POST',
      url: `/v1/payment_intents/${intent.id}/authorize`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: `client_secret=${intent.client_secret}&decision=decline&return_url=${encodeURIComponent('//evil.example/x')}`,
    });
    expect(response.headers.location).toBe('/');
    const after = await app.inject({ method: 'GET', url: `/v1/payment_intents/${intent.id}`, headers: KEY });
    expect(after.json()).toMatchObject({ status: 'requires_payment_method', last_payment_error: { code: 'authentication_failed' } });
  });

  it('completes an intent for the demo only with the secret key, and marks it', async () => {
    const intent = await create();
    expect((await app.inject({ method: 'POST', url: `/v1/payment_intents/${intent.id}/demo_complete`, payload: {} })).statusCode).toBe(401);
    const response = await app.inject({ method: 'POST', url: `/v1/payment_intents/${intent.id}/demo_complete`, headers: KEY, payload: {} });
    expect(response.json()).toMatchObject({ status: 'succeeded', demo: true });
  });

  it('refunds a paid intent once per idempotency key and never more than was paid', async () => {
    const intent = await create(10_000);
    const refund = (amount: number, key: string) =>
      app.inject({ method: 'POST', url: '/v1/refunds', headers: { ...KEY, 'idempotency-key': key }, payload: { payment_intent: intent.id, amount } });
    expect((await refund(100, 'r0')).json()).toMatchObject({ error: { code: 'intent_not_paid' } });
    await confirm(intent, '4242424242424242');
    const first = (await refund(4000, 'r1')).json() as { id: string };
    expect(((await refund(4000, 'r1')).json() as { id: string }).id).toBe(first.id);
    expect((await refund(7000, 'r2')).json()).toMatchObject({ error: { code: 'refund_exceeds_charge' } });
  });

  it('retries a webhook the application did not take', async () => {
    await app.close();
    let calls = 0;
    app = buildPaysim({
      apiKey: 'sk_test',
      webhookUrl: 'http://app.test/webhook',
      webhookSecret: 'whsec_test',
      webhookDelayMs: 0,
      deliver: async () => {
        calls += 1;
        return calls > 1;
      },
    });
    const intent = await create();
    await confirm(intent, '4242424242424242');
    await new Promise((resolve) => setTimeout(resolve, 2300));
    expect(calls).toBe(2);
  });
});
