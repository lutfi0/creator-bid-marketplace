import type { Pool } from '@bidbrief/infra';
import { createTestPool, insertTestAdvertiser, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runTool, type ToolContext } from '../src/assistant/tools';

let pool: Pool;
let context: ToolContext;

beforeAll(async () => {
  pool = await createTestPool();
});
afterAll(async () => {
  await pool.end();
});
beforeEach(async () => {
  await resetData(pool);
  const advertiserId = await insertTestAdvertiser(pool, 'Knife Brand');
  context = { db: pool, advertiserId, advertiserCountry: 'DE', feeBps: 1500 };
});

describe('semantic creator search', () => {
  it('finds cooking creators for a knife brief no bio mentions', async () => {
    await insertTestCreator(pool, { handle: 'chefanna', genres: ['food'], followers: 200_000 });
    await insertTestCreator(pool, { handle: 'gadgetgus', genres: ['tech'], followers: 300_000 });

    const result = await runTool(context, 'search_creators', { query: 'japanese chef knife' });

    expect(result.block?.type).toBe('creators');
    if (result.block?.type !== 'creators') return;
    expect(result.block.creators[0]?.handle).toBe('chefanna');
    const summary = result.summary as { creators: { handle: string; semantic_fit: number }[] };
    expect(summary.creators[0]?.semantic_fit).toBeGreaterThan(50);
  });

  it('shows the nearest field when the exact one is absent', async () => {
    await insertTestCreator(pool, { handle: 'gadgetgus', genres: ['tech'] });
    await insertTestCreator(pool, { handle: 'miatunes', genres: ['music'] });

    const result = await runTool(context, 'search_creators', { query: 'japanese chef knife', genres: ['food'] });

    const summary = result.summary as { relaxed: boolean; creators: { handle: string }[] };
    expect(summary.relaxed).toBe(true);
    expect(summary.creators.map((creator) => creator.handle)).toEqual(['gadgetgus']);
    expect(result.block?.type).toBe('creators');
  });

  it('uses stored pgvector similarities once vectors are built', async () => {
    await insertTestCreator(pool, { handle: 'chefanna', genres: ['food'] });
    await pool.query("UPDATE creators SET concept_vector = '[1,0,0,0,0,0,0,0,0,0,0]' WHERE handle = 'chefanna'");

    const result = await runTool(context, 'search_creators', { query: 'japanese chef knife' });

    expect(result.block?.type).toBe('creators');
  });

  it('leaves the database unchanged', async () => {
    await insertTestCreator(pool, { handle: 'chefanna', genres: ['food'] });
    const before = await pool.query('SELECT count(*)::int AS n FROM creators');
    await runTool(context, 'search_creators', { query: 'chef knife' });
    await runTool(context, 'get_creator', { creator: 'chefanna' });
    const after = await pool.query('SELECT count(*)::int AS n FROM creators');
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });

  it('allows the same handle on two platforms', async () => {
    await insertTestCreator(pool, { handle: 'oneperson', platform: 'tiktok' });
    await insertTestCreator(pool, { handle: 'oneperson', platform: 'instagram' });
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM creators WHERE handle = 'oneperson'");
    expect(rows[0]?.n).toBe(2);
  });
});
