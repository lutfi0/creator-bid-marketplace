import type { CreatorRow, Pool } from '@bidbrief/infra';
import { createTestPool, insertTestAdvertiser, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { groundingProblems } from '../src/assistant/grounding';
import { askedConditions, plan, runRules } from '../src/assistant/rules';
import { runTool, type AssistantBlock, type ToolContext, type ToolResult } from '../src/assistant/tools';

/** What a brand may rely on, whichever engine answers: the best only, never nothing, never silently wrong. */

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
  const advertiserId = await insertTestAdvertiser(pool, 'Luma Beauty');
  context = { db: pool, advertiserId, advertiserCountry: 'DE', feeBps: 1500 };
});

const shown = (result: ToolResult) => result.block as Extract<AssistantBlock, { type: 'creators' }>;
const handles = (result: ToolResult) => shown(result).creators.map((card) => card.handle);

/** A creator with the figures a test cares about. */
async function add(handle: string, figures: { genres?: string[]; country?: string; followers?: number; name?: string; quality?: number } = {}) {
  await insertTestCreator(pool, { handle });
  await pool.query(
    `UPDATE creators SET genres = coalesce($2, genres), audience_country = coalesce($3, audience_country),
            followers = coalesce($4, followers), display_name = coalesce($5, display_name), quality_score = $6, bio = NULL
      WHERE handle = $1`,
    [handle, figures.genres ?? null, figures.country ?? null, figures.followers ?? null, figures.name ?? null, figures.quality ?? null],
  );
}

describe('only the best are shown', () => {
  it('shows one creator when one meets the conditions, and adds nobody to fill the list', async () => {
    await add('fits', { genres: ['food'], country: 'FR' });
    await add('germanfood', { genres: ['food'], country: 'DE' });
    await add('frenchtech', { genres: ['tech'], country: 'FR' });

    const result = await runTool(context, 'search_creators', { genres: ['food'], markets: ['FR'] });

    expect(handles(result)).toEqual(['fits']);
    expect(shown(result).note).toBeUndefined();
    expect(shown(result).creators[0]).not.toHaveProperty('misses');
  });

  it('leaves out an account with weak audience quality when a sound one fits, and says it did', async () => {
    await add('sound', { genres: ['travel'] });
    await add('bought', { genres: ['travel'], followers: 900_000, quality: 30 });

    const result = await runTool(context, 'search_creators', { genres: ['travel'] });

    expect(handles(result)).toEqual(['sound']);
    expect(shown(result).note).toContain('left out');
  });

  it('does not count a word found inside another word', async () => {
    await add('martin', { genres: ['tech'] });

    const result = await runTool(context, 'search_creators', { query: 'art', platform: 'tiktok' });

    expect(shown(result).note).toContain('Nobody on the marketplace meets every condition');
    expect(shown(result).creators[0]?.misses?.join(' ')).toContain('art');
  });
});

describe('a price in the request', () => {
  it.each(['under 600 EUR', 'under €600', 'below 600 euros', 'max $2k'])('does not read "%s" as a follower count', (price) => {
    const prompt = `Find TikTok beauty creators in Germany ${price}`;
    expect(askedConditions(prompt)).toEqual({ platform: 'tiktok', markets: ['DE'] });
    expect(plan(prompt, [])[0]?.input).not.toHaveProperty('max_followers');
    // Nothing of the price is left among the words that are searched for.
    expect(plan(prompt, [])[0]?.input).toHaveProperty('query', 'beauty');
  });

  it('still reads a follower count beside it', () => {
    expect(askedConditions('beauty creators under 50k followers for 600 EUR')).toEqual({ max_followers: 50_000 });
  });

  it('says that the price was not applied', async () => {
    await add('beautyde', { genres: ['beauty'] });
    const { answer } = await runRules(context, 'Find beauty creators in Germany under 600 EUR', () => undefined);
    expect(answer).toMatch(/^I cannot filter by price/);
  });
});

describe('never nothing, and never silently wrong', () => {
  it('shows the closest creator and says on the card what differs', async () => {
    await add('smallfr', { genres: ['finance'], country: 'FR', followers: 40_000 });
    await add('bigde', { genres: ['finance'], country: 'DE', followers: 40_000 });

    const result = await runTool(context, 'search_creators', { genres: ['finance'], markets: ['FR'], max_followers: 2_000 });

    expect(handles(result)).toEqual(['smallfr']);
    expect(shown(result).title).toBe('Closest fits');
    expect(shown(result).note).toContain('Nobody on the marketplace meets every condition');
    expect(shown(result).creators[0]?.misses).toEqual(['40K followers, over 2K']);
  });

  it('says that nobody is rising instead of returning nothing', async () => {
    await add('steady', { genres: ['fitness'], country: 'US' });

    const result = await runTool(context, 'rising_creators', { genres: ['fitness'], markets: ['US'] });

    expect(handles(result)).toEqual(['steady']);
    expect(shown(result).creators[0]?.misses?.[0]).toContain('Not rising');
  });

  it('offers the closest name for a misspelt one, and suggestions for an unknown one', async () => {
    await add('milabrandt', { genres: ['beauty'], name: 'Mila Brandt' });

    const near = await runTool(context, 'get_creator', { creator: 'Milla Brant' });
    expect(handles(near)).toEqual(['milabrandt']);
    expect(shown(near).note).toContain('Did you mean');

    const unknown = await runTool(context, 'draft_direct_offer', { creator: 'Zorblax Quintero' });
    expect(shown(unknown).note).toContain('There is no creator called “Zorblax Quintero”');
    expect(shown(unknown).creators.length).toBeGreaterThan(0);
  });

  it('says that nobody works on a subject and suggests from the brand’s own field', async () => {
    await add('milabrandt', { genres: ['beauty'] });

    const result = await runTool(context, 'search_creators', { query: 'electric toothbrush' });

    expect(shown(result).note).toContain('Nobody on the marketplace has anything about');
    expect(handles(result)).toEqual(['milabrandt']);
  });

  it('suggests creators to a brand that follows nobody', async () => {
    await add('milabrandt', { genres: ['beauty'] });

    const result = await runTool(context, 'watchlist_summary', {});

    expect(shown(result).note).toContain('You do not follow anyone yet');
    expect(handles(result)).toEqual(['milabrandt']);
  });

  it('keeps a country the person named, even when a lookup leaves it out', async () => {
    await add('inde', { genres: ['beauty'], country: 'DE' });
    await add('inus', { genres: ['beauty'], country: 'US', followers: 900_000 });
    context.asked = askedConditions('beauty creators in Germany');

    const result = await runTool(context, 'search_creators', { genres: ['beauty'] });

    expect(handles(result)).toEqual(['inde']);
  });
});

describe('what a language model writes is checked against what was looked up', () => {
  const everyone = async () => (await pool.query<CreatorRow>('SELECT * FROM creators')).rows;

  it('passes figures and names that came from a lookup', async () => {
    await add('milabrandt', { genres: ['beauty'], name: 'Mila Brandt', followers: 128_000 });
    const result = await runTool(context, 'get_creator', { creator: 'milabrandt' });

    expect(groundingProblems('Mila Brandt has about 128K followers.', [result], await everyone(), 'research mila')).toEqual([]);
  });

  it('catches a figure and a name that no lookup returned', async () => {
    await add('milabrandt', { genres: ['beauty'], name: 'Mila Brandt', followers: 128_000 });
    await add('jakefield', { genres: ['travel'], name: 'Jake Field' });
    const result = await runTool(context, 'get_creator', { creator: 'milabrandt' });

    const problems = groundingProblems('Mila Brandt has 2.4M followers; Jake Field is better.', [result], await everyone(), 'research mila');

    expect(problems.join(' ')).toContain('2.4M');
    expect(problems.join(' ')).toContain('Jake Field');
  });
});
