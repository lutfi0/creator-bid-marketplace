import type { Pool } from '@bidbrief/infra';
import { createTestPool, FakeLedger, insertTestAdvertiser, insertTestCampaign, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';

let pool: Pool;
let app: App;
let brandId: string;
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
  brandId = await insertTestAdvertiser(pool, 'Luma Beauty');
  creatorId = await insertTestCreator(pool, { handle: 'milabrandt' });
  campaignId = await insertTestCampaign(pool, brandId, { closesIn: 3600 });
});

async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, guest = false) {
  const response = await app.fastify.inject({ method, url, payload, headers: guest ? { cookie: 'other=1; bidbrief_guest=1' } : {} });
  return { status: response.statusCode, body: response.body ? response.json() : null };
}

describe('acting as someone', () => {
  it('needs no sign-in: whoever is chosen can be read and acted for', async () => {
    expect((await call('GET', '/api/identities')).status).toBe(200);
    expect((await call('GET', `/api/creators/${creatorId}/campaigns`)).status).toBe(200);
    expect((await call('PUT', `/api/creators/${creatorId}/bids/${campaignId}`, { amountMinor: 30_000 })).status).toBe(200);
  });

  it('lets a guest look at everything', async () => {
    for (const url of ['/api/identities', `/api/creators/${creatorId}/campaigns`, `/api/advertisers/${brandId}/campaigns`]) {
      expect((await call('GET', url, undefined, true)).status).toBe(200);
    }
  });

  it('refuses a change from a guest, however the address is spelled', async () => {
    for (const url of [`/api/creators/${creatorId}/bids/${campaignId}`, `/api/%63reators/${creatorId}/bids/${campaignId}`]) {
      const reply = await call('PUT', url, { amountMinor: 30_000 }, true);
      expect(reply.status).toBe(403);
      expect(reply.body.error.code).toBe('read_only');
    }
    expect((await call('POST', '/api/advertisers', { name: 'Guest Brand', country: 'DE' }, true)).status).toBe(403);
    expect((await pool.query('SELECT count(*)::int AS n FROM bids')).rows[0].n).toBe(0);
  });

  it('answers an unreadable character in a name without a server error', async () => {
    const reply = await call('POST', '/api/advertisers', { name: 'Lu\u0000ma', country: 'DE' });
    expect(reply.status).toBe(400);
  });
});
