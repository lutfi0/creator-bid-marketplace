import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Pool } from '@bidbrief/infra';
import { createTestPool, insertTestAdvertiser, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ask, type AssistantEvent } from '../src/assistant/service';

/**
 * The language model's path, with a stand-in model that misbehaves on purpose. Whatever it does,
 * the brand gets results from the database and a text that matches them.
 */

let pool: Pool;
let advertiserId: string;
let provider: Server;
let baseUrl: string;
/** What the stand-in answers, one reply per round. */
let replies: object[] = [];

const says = (content: string) => ({ choices: [{ finish_reason: 'stop', message: { content } }] });
const looksUp = (name: string, input: object) => ({
  choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'call-1', type: 'function', function: { name, arguments: JSON.stringify(input) } }] } }],
});

beforeAll(async () => {
  pool = await createTestPool();
  provider = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(replies.shift() ?? says('Nothing more.')));
  });
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
});
afterAll(async () => {
  provider.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData(pool);
  advertiserId = await insertTestAdvertiser(pool, 'Luma Beauty');
  await insertTestCreator(pool, { handle: 'milabrandt' });
  await pool.query("UPDATE creators SET display_name = 'Mila Brandt', followers = 128000, genres = '{beauty}', audience_country = 'DE'");
});

async function request(prompt: string) {
  const events: AssistantEvent[] = [];
  const row = await ask(
    pool,
    { apiKey: 'test-key', baseUrl, model: 'stand-in', monthlyAllowance: 100 },
    { db: pool, advertiserId, advertiserCountry: 'DE', feeBps: 1500 },
    { name: 'Luma Beauty', country: 'DE' },
    prompt,
    (event) => events.push(event),
  );
  return { row, events };
}

describe('a language model that does not behave', () => {
  it('answers without looking anyone up: the creators are looked up for it', async () => {
    replies = [says('I could not find anyone suitable.')];

    const { row } = await request('beauty creators in Germany');

    expect(row.blocks[0]).toMatchObject({ type: 'creators' });
    expect(row.answer).not.toContain('could not find anyone');
    expect(row.answer).toContain('Mila Brandt');
  });

  it('states a figure no lookup returned: its text is replaced by the facts', async () => {
    replies = [looksUp('search_creators', { genres: ['beauty'] }), says('Mila Brandt has 2.4M followers and is the obvious choice.')];

    const { row } = await request('beauty creators');

    expect(row.answer).not.toContain('2.4M');
    expect(row.answer).toContain('128K followers');
  });

  it('writes a sound answer: it is kept as written', async () => {
    replies = [looksUp('search_creators', { genres: ['beauty'] }), says('Mila Brandt is the one fit, with 128K followers.')];

    const { row } = await request('beauty creators');

    expect(row.answer).toBe('Mila Brandt is the one fit, with 128K followers.');
  });

  it('drops a country the person named: the search keeps it and says that nobody fits it', async () => {
    replies = [looksUp('search_creators', { genres: ['beauty'] }), says('One creator comes closest.')];

    const { row } = await request('beauty creators in France');

    expect(row.blocks[0]).toMatchObject({ type: 'creators', title: 'Closest fits' });
    expect((row.blocks[0] as { note: string }).note).toContain('Nobody on the marketplace meets every condition');
  });
});
