import { GENRES, type Genre, type Market, type Platform } from '@bidbrief/domain';
import type { CreatorRow } from '@bidbrief/infra';
import { countryName, normalise, runTool, suggestForBrand, type AssistantBlock, type CreatorCard, type ToolContext, type ToolName, type ToolResult } from './tools';

/**
 * The assistant without a language model.
 *
 * DEMO FALLBACK, on purpose: with no ASSISTANT_API_KEY set there is nothing to send a request to,
 * and the assistant should still work straight after `docker compose up`. This engine
 * reads the request with plain rules (keywords, genres, countries, numbers, creator names), calls
 * the same tools the language model would call, and writes its answer from the results with
 * templates. It understands straightforward requests and says so when it does not understand one.
 * The page tells the brand which mode is running; the server prints it once at start-up.
 */

export interface Plan {
  tool: ToolName;
  input: Record<string, unknown>;
}

/** Words that stand for a genre. The genre's own name is always one of them. */
const GENRE_WORDS: Record<Genre, string[]> = {
  beauty: ['beauty', 'skincare', 'skin care', 'makeup', 'make up', 'cosmetics', 'hair', 'guzellik', 'cilt bakimi', 'makyaj'],
  comedy: ['comedy', 'funny', 'humor', 'humour', 'sketch', 'sketches', 'komedi', 'mizah'],
  fashion: ['fashion', 'style', 'streetwear', 'street style', 'outfit', 'outfits', 'clothing', 'moda', 'giyim'],
  finance: ['finance', 'money', 'investing', 'budgeting', 'fintech', 'savings', 'finans', 'yatirim'],
  fitness: ['fitness', 'workout', 'workouts', 'gym', 'running', 'sport', 'sports', 'training', 'spor', 'egzersiz'],
  food: ['food', 'cooking', 'recipe', 'recipes', 'baking', 'coffee', 'restaurant', 'chef', 'chefs', 'kitchen', 'knife', 'knives', 'culinary', 'yemek', 'mutfak', 'tarif'],
  gaming: ['gaming', 'games', 'gamer', 'gamers', 'esports', 'streamer', 'oyun', 'oyuncu'],
  lifestyle: ['lifestyle', 'daily life', 'vlog', 'vlogs', 'home'],
  music: ['music', 'musician', 'musicians', 'singer', 'singers', 'songs', 'band', 'muzik'],
  tech: ['tech', 'technology', 'gadget', 'gadgets', 'software', 'apps', 'review', 'reviews', 'reviewer', 'unboxing', 'teknoloji'],
  travel: ['travel', 'trips', 'outdoor', 'outdoors', 'hiking', 'city trips', 'seyahat', 'gezi'],
};

const MARKET_WORDS: Record<Market, string[]> = {
  DE: ['germany', 'german', 'deutschland', 'dach', 'almanya'],
  FR: ['france', 'french', 'fransa'],
  UK: ['uk', 'united kingdom', 'britain', 'british', 'england', 'english', 'ingiltere'],
  // Not the bare word "us": "show us creators" is not a request about the United States.
  US: ['usa', 'u s', 'united states', 'america', 'american', 'in the us', 'us audience', 'us market', 'us based', 'amerika', 'abd'],
};

const PLATFORM_WORDS: Record<Platform, string[]> = {
  tiktok: ['tiktok', 'tik tok'],
  instagram: ['instagram', 'insta', 'reel', 'reels'],
};

const has = (text: string, phrases: readonly string[]): boolean => phrases.some((phrase) => new RegExp(`(^| )${phrase}( |$)`).test(text));

/**
 * The conditions a request states in so many words: country, platform, size, "rising". Every search
 * made for the request keeps them, whichever engine asks for it.
 */
export function askedConditions(prompt: string): { platform?: Platform; markets?: Market[]; min_followers?: number; max_followers?: number; rising_only?: boolean } {
  const text = normalise(withoutPrices(prompt));
  const markets = (Object.keys(MARKET_WORDS) as Market[]).filter((market) => has(text, MARKET_WORDS[market]));
  const platforms = (Object.keys(PLATFORM_WORDS) as Platform[]).filter((platform) => has(text, PLATFORM_WORDS[platform]));
  const size = sizeRange(text);
  return {
    // Two platforms named are not a condition: either would do.
    ...(platforms.length === 1 ? { platform: platforms[0] } : {}),
    ...(markets.length ? { markets } : {}),
    ...(size ?? {}),
    ...(has(text, RISING_WORDS) ? { rising_only: true } : {}),
  };
}

/** An amount of money, such as "600 EUR", "€600" or "2k dollars". */
const PRICE = /(?:[€$£]\s?\d[\d.,]*\s?k?(?![a-z0-9])|\d[\d.,]*\s?k?\s?(?:€|\$|£|(?:eur|euros?|usd|dollars?|gbp|pounds?)(?![a-z])))/gi;

/** The request without its amounts of money, so that "under 600 EUR" is not read as a follower count. */
export const withoutPrices = (prompt: string): string => prompt.replace(PRICE, ' ');

/** Whether the request names a price. The search cannot filter by one, and the answer says so. */
export const namesPrice = (prompt: string): boolean => withoutPrices(prompt) !== prompt;

const RISING_WORDS = ['rising', 'growing', 'trending', 'up and coming', 'on the rise', 'fast growing', 'momentum', 'breaking out', 'yukselen', 'buyuyen'];

/** Turns a request into the tool calls that answer it. Pure: it reads the text and the list of creators. */
export function plan(prompt: string, creators: readonly CreatorRow[]): Plan[] {
  const text = normalise(prompt);
  const named = mentionedCreators(prompt, creators);

  const genres = GENRES.filter((genre) => has(text, GENRE_WORDS[genre]));
  const markets = (Object.keys(MARKET_WORDS) as Market[]).filter((market) => has(text, MARKET_WORDS[market]));
  const platform = (Object.keys(PLATFORM_WORDS) as Platform[]).find((p) => has(text, PLATFORM_WORDS[p]));
  const searched = normalise(withoutPrices(prompt));
  const size = sizeRange(searched);
  const rising = has(text, RISING_WORDS);
  const filter = {
    ...(genres.length ? { genres } : {}),
    ...(markets.length ? { markets } : {}),
    ...(platform ? { platform } : {}),
  };

  const wantsDraft = has(text, ['draft', 'write', 'prepare', 'compose', 'create']);
  if (wantsDraft && has(text, ['offer', 'direct offer', 'proposal', 'pitch']) && named[0]) {
    const fee = text.match(/(\d[\d ]*) ?(eur|euro|euros|usd|dollars)/);
    return [
      {
        tool: 'draft_direct_offer',
        input: { creator: named[0].handle, ...(aboutOf(prompt) ? { about: aboutOf(prompt) } : {}), ...(fee ? { fee_minor: Number(fee[1]?.replace(/ /g, '')) * 100 } : {}), ...(/\b(eur|euros?)\b|€/i.test(prompt) ? { currency: 'EUR' as const } : /\b(usd|dollars?)\b|\$/i.test(prompt) ? { currency: 'USD' as const } : {}) },
      },
    ];
  }
  if (wantsDraft && has(text, ['brief', 'campaign'])) {
    return [{ tool: 'draft_campaign_brief', input: { about: aboutOf(prompt) ?? prompt.trim().slice(0, 200), ...(platform ? { platform } : {}), ...(markets[0] ? { market: markets[0] } : {}), ...(genres.length ? { genres } : {}) } }];
  }
  // Two or more names in one request are a comparison, whatever the verb.
  if (named.length >= 2) {
    return [{ tool: 'compare_creators', input: { creators: named.slice(0, 4).map((creator) => creator.handle) } }];
  }
  if (named[0] && has(text, ['similar', 'like', 'lookalike', 'alike', 'alternatives', 'alternative'])) {
    return [{ tool: 'search_creators', input: { similar_to: named[0].handle, ...filter, limit: 6 } }];
  }
  if (named[0]) return [{ tool: 'get_creator', input: { creator: named[0].handle } }];
  // A person asked for by name who is not here is still a lookup, so the answer can say so.
  const sought = prompt.match(/^\s*(?:[Rr]esearch|[Ll]ook up|[Tt]ell me about|[Pp]rofile of)\s+@?([\p{Lu}][\p{L}.'-]+(?:\s+[\p{Lu}][\p{L}.'-]+){0,3})\s*[?.!]?\s*$/u);
  if (sought) return [{ tool: 'get_creator', input: { creator: sought[1]! } }];
  if (has(text, ['watchlist', 'watch list', 'follow', 'following', 'my list', 'my creators'])) {
    return [{ tool: 'watchlist_summary', input: {} }];
  }
  if (rising && !size && !has(text, ['engagement'])) return [{ tool: 'rising_creators', input: { ...filter, limit: 6 } }];

  const engagement = has(text, ['high engagement', 'engaged', 'strong engagement', 'best engagement', 'good engagement', 'engagement']);
  const searching = genres.length > 0 || markets.length > 0 || !!platform || !!size || rising || engagement || has(text, ['creator', 'creators', 'influencer', 'influencers', 'find', 'search', 'who', 'looking for', 'recommend', 'suggest', 'someone', 'anyone', 'people', 'person', 'talent', 'promote', 'advertise', 'bul', 'oner']);
  if (!searching) return [];

  // Words that are not a country or platform filter stay in the query: the search reads them as
  // topics, so "japanese chef knife" activates the cooking field even though "chef" and "knife"
  // also set the genre filter. A query that matches no word is carried by the topic similarity,
  // so "street style creators in Germany" does not come back empty over the word "creators".
  const leftover = freeWords(searched, [...markets.flatMap((m) => MARKET_WORDS[m]), ...(platform ? PLATFORM_WORDS[platform] : [])]).slice(0, 200);
  return [
    {
      tool: 'search_creators',
      input: {
        ...filter,
        ...(size ?? {}),
        ...(rising ? { rising_only: true } : {}),
        ...(engagement ? { engagement_above_tier_median: true } : {}),
        ...(leftover ? { query: leftover } : {}),
        limit: 6,
      },
    },
  ];
}

/** Creators named in the request, by full name, handle, or an unambiguous first name. */
export function mentionedCreators(prompt: string, creators: readonly CreatorRow[]): CreatorRow[] {
  const text = ` ${normalise(prompt)} `;
  const found: CreatorRow[] = [];
  for (const creator of creators) {
    const name = normalise(creator.display_name);
    const handle = normalise(creator.handle);
    if ((name.includes(' ') && text.includes(` ${name} `)) || text.includes(` ${handle} `) || prompt.toLowerCase().includes(`@${creator.handle}`)) found.push(creator);
  }
  if (found.length > 0) return found;
  // "Research Mila": a first name is enough when exactly one creator has it.
  const firstNames = new Map<string, CreatorRow[]>();
  for (const creator of creators) {
    const first = normalise(creator.display_name).split(' ')[0] as string;
    if (first.length < 3) continue;
    firstNames.set(first, [...(firstNames.get(first) ?? []), creator]);
  }
  for (const [first, matches] of firstNames) {
    if (matches.length === 1 && text.includes(` ${first} `) && !COMMON_WORDS.has(first)) found.push(matches[0] as CreatorRow);
  }
  return found;
}

/** First names that are also everyday words in a request. They are not read as a creator. */
const COMMON_WORDS = new Set(['sage', 'luna', 'nova', 'harper', 'will', 'may', 'art', 'grace', 'joy']);

function sizeRange(text: string): { min_followers?: number; max_followers?: number } | null {
  const amount = (digits: string, unit: string | undefined): number => Number(digits.replace(',', '.')) * (unit === 'm' || unit === 'million' ? 1_000_000 : unit === 'k' || unit === 'thousand' ? 1_000 : 1);
  const between = text.match(/(?:between|from) (\d+(?:[.,]\d+)?) ?(k|m|thousand|million)? (?:and|to) (\d+(?:[.,]\d+)?) ?(k|m|thousand|million)?/);
  if (between) return { min_followers: amount(between[1] as string, between[2] ?? between[4]), max_followers: amount(between[3] as string, between[4]) };
  const under = text.match(/(?:under|below|less than|up to|max|at most|smaller than) (\d+(?:[.,]\d+)?) ?(k|m|thousand|million)?/);
  if (under) return { max_followers: amount(under[1] as string, under[2]) };
  const over = text.match(/(?:over|above|more than|at least|min|bigger than|larger than) (\d+(?:[.,]\d+)?) ?(k|m|thousand|million)?/);
  if (over) return { min_followers: amount(over[1] as string, over[2]) };
  if (has(text, ['nano'])) return { max_followers: 10_000 };
  if (has(text, ['micro', 'small', 'smaller'])) return { min_followers: 10_000, max_followers: 50_000 };
  if (has(text, ['mid', 'mid size', 'medium'])) return { min_followers: 50_000, max_followers: 500_000 };
  if (has(text, ['macro', 'big', 'large', 'biggest', 'largest'])) return { min_followers: 500_000 };
  return null;
}

/** What comes after "about", "for" or "on" in a request to draft something. */
function aboutOf(prompt: string): string | null {
  const match = prompt.match(/\b(?:about|for our|for the|for my|on our|on the|promoting|to promote)\s+(.{3,200})$/i);
  return match ? (match[1] as string).trim().replace(/[.?!]+$/, '') : null;
}

const STOP_WORDS = new Set(
  'a an the and or of in on for with to from by at is are be me my our your i we you who what which that this these those please can could would should show find search get give list need want looking look some any all good best top great over under below above between least most than more less max maximum price fee budget cost rate creator creators influencer influencers people person someone anyone account accounts audience audiences followers follower high low engagement engaged rising growing trending have has do does about them their there'.split(
    ' ',
  ),
);

/** The same kind of words in Turkish, and the Turkish genre and country words read above: none is a subject. */
for (const word of 'icerik ureticisi ureticileri uretici bul bana icin ve olan kisi kisiler goster oner ara hesap hesaplari takipci guzellik cilt bakimi makyaj komedi mizah moda giyim finans yatirim spor egzersiz yemek mutfak tarif oyun oyuncu muzik teknoloji seyahat gezi almanya fransa ingiltere amerika abd yukselen buyuyen'.split(' '))
  STOP_WORDS.add(word);

function freeWords(text: string, used: readonly string[]): string {
  let rest = ` ${text} `;
  for (const phrase of used) rest = rest.replace(new RegExp(` ${phrase} `, 'g'), ' ');
  return rest
    .split(' ')
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word) && !/^\d/.test(word))
    .join(' ');
}

/* ---------- Running a request ---------- */

export interface RulesOutcome {
  answer: string;
  results: ToolResult[];
}

export async function runRules(context: ToolContext, prompt: string, onResult: (result: ToolResult) => void): Promise<RulesOutcome> {
  const creators = (await context.db.query<CreatorRow>('SELECT * FROM creators ORDER BY followers DESC')).rows;
  const steps = plan(prompt, creators);
  if (steps.length === 0) {
    // Nothing specific to look for: say so, and still show who is strongest in the brand's field.
    const result = await suggestForBrand(context, 'I could not read a specific request.');
    onResult(result);
    return {
      answer: `${describe(result, creators)} I can search by genre, country, platform, size or engagement, look up or compare creators by name, show who is rising, and draft an offer or a campaign brief.`,
      results: [result],
    };
  }
  const results: ToolResult[] = [];
  for (const step of steps) {
    const result = await runTool(context, step.tool, step.input);
    results.push(result);
    onResult(result);
  }
  const answer = results.map((result) => describe(result, creators)).join('\n\n');
  const searches = steps.some((step) => step.tool === 'search_creators' || step.tool === 'rising_creators');
  const caveat = searches && namesPrice(prompt) ? 'I cannot filter by price, so the amount in your request is not applied. ' : '';
  return { answer: caveat + answer, results };
}

/** One or two sentences that say what a result shows. Figures come from the result, never from memory. */
export function describe(result: ToolResult, creators: readonly CreatorRow[]): string {
  const block = result.block;
  if (!block) return `There are no creators on the marketplace to show yet (${creators.length} registered).`;
  switch (block.type) {
    case 'creators': {
      const top = block.creators[0] as CreatorCard;
      const growth = `${signed(top.trend.followers4w)} followers in four weeks`;
      const figures = `${compact(top.followers)} followers, ${percent(top.engagementRate)} engagement${top.qualityScore === null ? ', figures self-reported' : `, audience quality ${top.qualityScore} of 100`} and ${growth}`;
      // What has to be said first: that nobody meets everything, or that a name was not found.
      if (block.note) return `${block.note} ${block.creators.length === 1 ? 'That is' : 'First is'} ${top.displayName}: ${figures}.`;
      const more = block.total > block.creators.length ? ` These are the ${block.creators.length} that fit best.` : '';
      const lead =
        result.step.tool === 'rising_creators'
          ? `${count(block.total, 'creator')} ${block.total === 1 ? 'is' : 'are'} rising by the marketplace rule: followers and typical views both up over four weeks, judged against their size.`
          : `${count(block.total, 'creator')} ${block.total === 1 ? 'fits' : 'fit'}.`;
      return `${lead}${more} ${top.displayName} leads the list with ${figures}.`;
    }
    case 'profile': {
      const c = block.creator;
      const vs = c.engagementVsTier > 1.02 ? 'above' : c.engagementVsTier < 0.98 ? 'below' : 'at';
      const together = block.history.length === 0 ? 'You have not worked together yet.' : `You have ${count(block.history.length, 'earlier offer')} with them on record.`;
      return `${block.note ? `${block.note} ` : ''}${c.displayName} (@${c.handle}) makes ${c.genres.join(' and ')} content on ${platformName(c.platform)}: ${compact(c.followers)} followers, ${compact(c.avgViews)} typical views, ${Math.round(c.audienceShare * 100)}% of the audience in ${countryName(c.audienceCountry)}. Engagement is ${percent(c.engagementRate)}, ${vs} the median for accounts of ${c.tier} followers. Over four weeks followers moved ${signed(c.trend.followers4w)} and views ${signed(c.trend.views4w)}${c.trend.rising ? ', which counts as rising' : ''}. A fair fee for one video is about ${money(c.fairFee.suggestedMinor, c.fairFee.currency)}. ${together}`;
    }
    case 'comparison': {
      const byReach = [...block.creators].sort((a, b) => b.avgViews * b.audienceShare - a.avgViews * a.audienceShare)[0] as CreatorCard;
      const byEngagement = [...block.creators].sort((a, b) => b.engagementVsTier - a.engagementVsTier)[0] as CreatorCard;
      const byGrowth = [...block.creators].sort((a, b) => (b.trend.followers4w ?? 0) - (a.trend.followers4w ?? 0))[0] as CreatorCard;
      return `${byReach.displayName} reaches the most people per video. ${byEngagement.displayName} has the strongest engagement for their size, and ${byGrowth.displayName} is growing fastest (${signed(byGrowth.trend.followers4w)} followers in four weeks). The table has the figures side by side, with a fair fee for each.`;
    }
    case 'watchlist': {
      const up = block.creators.filter((c) => c.trend.direction === 'rising' || c.trend.direction === 'up');
      const down = block.creators.filter((c) => c.trend.direction === 'down');
      const best = block.creators[0] as CreatorCard;
      return `You follow ${count(block.creators.length, 'creator')}: ${up.length} growing, ${down.length} losing ground, the rest steady. ${best.displayName} moved most, ${signed(best.trend.followers4w)} followers in four weeks.`;
    }
    case 'offer_draft':
      return `Here is a draft for ${block.draft.creatorName}. The fee of ${money(block.draft.feeMinor, block.draft.currency)} is their fair fee at the usual price for their platform and audience. Nothing has been sent: open the draft to change it and send it yourself.`;
    case 'brief_draft':
      return `Here is a draft brief. ${count(block.draft.matchingCreators, 'creator')} on the marketplace would match its platform, country and genres. Nothing has been published: open it in the campaign form to set the budget and publish it yourself.`;
  }
}

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;
const percent = (fraction: number): string => `${Math.round(fraction * 1000) / 10}%`;
const signed = (change: number | null): string => (change === null ? 'an unknown amount' : `${change >= 0 ? '+' : ''}${Math.round(change * 1000) / 10}%`);
const platformName = (platform: Platform): string => (platform === 'tiktok' ? 'TikTok' : 'Instagram');
const money = (minor: number, currency: string): string => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(minor / 100)} ${currency}`;

function compact(value: number): string {
  if (value >= 1_000_000) return `${Math.round(value / 100_000) / 10}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return String(value);
}

/** Used by the interface for its list of results. */
export function blocksOf(results: readonly ToolResult[]): AssistantBlock[] {
  return results.flatMap((result) => (result.block ? [result.block] : []));
}
