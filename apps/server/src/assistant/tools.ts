import {
  benchmarkCpmMinor,
  costMinor,
  creatorConceptVector,
  expandTerms,
  followerTier,
  GENRES,
  MARKETS,
  PLATFORMS,
  queryConceptVector,
  tierMedianEngagement,
  topConcepts,
  trend,
  type Currency,
  type Genre,
  type Market,
  type Platform,
  type Trend,
} from '@bidbrief/domain';
import { conceptSimilarities, loadHistory, readInsights, sampleSeries, type CreatorRow, type Queryable } from '@bidbrief/infra';
import { z } from 'zod';
import { fairFee } from '../services/direct';
import { likeness, noteFor, rank, type Wanted } from './match';

/**
 * What the assistant can do. Each tool reads from the marketplace database and returns plain data.
 *
 * None of them writes anything. A tool that "drafts" returns a filled form for a person to read
 * and send; sending, following and spending are buttons in the interface, pressed by a person.
 * There is a test that runs every tool and checks the database is unchanged afterwards.
 *
 * Both engines (the language model and the rule-based one) call exactly these functions, so what
 * the brand sees is built from the same data whichever one is running.
 */

export interface ToolContext {
  db: Queryable;
  advertiserId: string;
  advertiserCountry: string;
  feeBps: number;
  /** Conditions the person stated in so many words. A search may add to them but not drop them. */
  asked?: Partial<z.infer<(typeof TOOL_INPUTS)['search_creators']>>;
}

export interface CreatorCard {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  platform: Platform;
  genres: Genre[];
  audienceCountry: Market;
  audienceShare: number;
  followers: number;
  avgViews: number;
  engagementRate: number;
  /** Engagement against the median of creators of the same size on the same platform. */
  engagementVsTier: number;
  tier: string;
  trend: Trend;
  /** True when this brand follows the creator. */
  followed: boolean;
  /** The audience quality score from 0 to 100, or null while the figures are self-reported. */
  qualityScore: number | null;
  /** The conditions of the request this creator does not meet. Absent when they meet all of them. */
  misses?: string[];
  /** What one video would fairly cost at the usual price for their platform and audience. */
  fairFee: { currency: Currency; suggestedMinor: number; rangeLowMinor: number; rangeHighMinor: number; costMinor: number; cpmMinor: number };
}

export interface OfferDraft {
  creatorId: string;
  creatorName: string;
  title: string;
  brief: string;
  type: 'product' | 'music' | 'app';
  currency: Currency;
  feeMinor: number;
  answerInDays: number;
}

export interface BriefDraft {
  title: string;
  brief: string;
  type: 'product' | 'music' | 'app';
  platform: Platform;
  market: Market;
  genres: Genre[];
  targetCpmMinor: number;
  currency: Currency;
  matchingCreators: number;
}

/** A result, ready to be drawn. The interface has one component per type. */
export type AssistantBlock =
  /** `note` is what the brand has to be told: shown above the results, whoever wrote the answer. */
  | { type: 'creators'; title: string; creators: CreatorCard[]; total: number; note?: string }
  | {
      type: 'profile';
      note?: string;
      creator: CreatorCard;
      series: { date: string; followers: number; avgViews: number }[];
      history: { kind: 'campaign' | 'direct'; title: string; status: string; amountMinor: number; currency: string; at: string }[];
    }
  | { type: 'comparison'; creators: CreatorCard[]; note?: string }
  | { type: 'watchlist'; creators: CreatorCard[] }
  | { type: 'offer_draft'; draft: OfferDraft; creator: CreatorCard }
  | { type: 'brief_draft'; draft: BriefDraft };

export interface AssistantStep {
  tool: ToolName;
  /** What it looked at, in words, for the list the brand sees. */
  label: string;
}

export interface ToolResult {
  step: AssistantStep;
  /** Null when there is nothing to draw, for example a creator who was not found. */
  block: AssistantBlock | null;
  /** A compact version of the result for the language model to read. */
  summary: unknown;
}

/* ---------- Inputs ---------- */

const genre = z.enum(GENRES);
const market = z.enum(MARKETS);
const platform = z.enum(PLATFORMS);

export const TOOL_INPUTS = {
  search_creators: z.object({
    query: z.string().max(200).optional(),
    genres: z.array(genre).max(5).optional(),
    markets: z.array(market).max(4).optional(),
    platform: platform.optional(),
    min_followers: z.number().int().min(0).optional(),
    max_followers: z.number().int().min(0).optional(),
    min_engagement_rate: z.number().min(0).max(1).optional(),
    engagement_above_tier_median: z.boolean().optional(),
    rising_only: z.boolean().optional(),
    similar_to: z.string().max(80).optional(),
    limit: z.number().int().min(1).max(12).optional(),
  }),
  get_creator: z.object({ creator: z.string().min(1).max(80) }),
  compare_creators: z.object({ creators: z.array(z.string().min(1).max(80)).min(2).max(4) }),
  rising_creators: z.object({
    genres: z.array(genre).max(5).optional(),
    markets: z.array(market).max(4).optional(),
    platform: platform.optional(),
    limit: z.number().int().min(1).max(12).optional(),
  }),
  watchlist_summary: z.object({}),
  draft_direct_offer: z.object({
    creator: z.string().min(1).max(80),
    about: z.string().max(400).optional(),
    fee_minor: z.number().int().positive().optional(),
    /** The currency the person named for the fee. */
    currency: z.enum(['EUR', 'USD']).optional(),
  }),
  draft_campaign_brief: z.object({
    about: z.string().min(1).max(400),
    platform: platform.optional(),
    market: market.optional(),
    genres: z.array(genre).max(5).optional(),
  }),
} as const;

export type ToolName = keyof typeof TOOL_INPUTS;
export const TOOL_NAMES = Object.keys(TOOL_INPUTS) as ToolName[];

/** What each tool is for, in the words the language model reads. */
export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  search_creators:
    'Search the creators on the marketplace. Use it whenever the person looks for creators by topic, genre, country, platform, size or engagement, or for creators similar to one they name. Free text matches name, handle, bio and genres by word and by topic: a product brief finds creators in that field even when their bio never names the product, and when nobody works in the exact field the nearest fields are shown. `genres` is a hard filter, so leave it empty for topic searches. Returns up to `limit` creators with their figures, four-week trend and a fair fee for one video.',
  get_creator:
    'Look up one creator by name or handle: profile, figures, twelve-week trend, a fair fee, and what this brand and the creator have done together so far. Use it before saying anything specific about a creator.',
  compare_creators: 'Put two to four creators side by side: reach, engagement, trend, a fair fee and the cost per 1,000 views that fee comes to.',
  rising_creators:
    'Creators who are rising by the marketplace rule (followers and typical views both growing over four weeks, judged against their size tier). Optional filters narrow by genre, audience country or platform.',
  watchlist_summary: 'The creators this brand follows, each with their four-week and twelve-week trend. Use it for questions about "my watchlist" or "who I follow".',
  draft_direct_offer:
    'Write a draft of a direct offer to one creator: a title, a brief, and a fee based on their fair fee. It only returns the draft. It does not send it. The person reviews it and sends it themselves.',
  draft_campaign_brief:
    'Write a draft of a campaign brief from a short description of what the brand wants made: title, brief, platform, audience country, genres and a target cost per 1,000 views, with how many creators would match. It only returns the draft.',
};

/* ---------- Building cards ---------- */

const brandCurrency = (country: string): Currency => (country === 'US' ? 'USD' : 'EUR');

async function followedIds(context: ToolContext): Promise<Set<string>> {
  const { rows } = await context.db.query<{ creator_id: string }>('SELECT creator_id FROM watchlist WHERE advertiser_id = $1', [context.advertiserId]);
  return new Set(rows.map((row) => row.creator_id));
}

async function toCards(context: ToolContext, creators: CreatorRow[]): Promise<{ cards: CreatorCard[]; history: Awaited<ReturnType<typeof loadHistory>> }> {
  const [history, followed] = await Promise.all([loadHistory(context.db, creators.map((creator) => creator.id)), followedIds(context)]);
  const currency = brandCurrency(context.advertiserCountry);
  const cards = creators.map((creator): CreatorCard => {
    const fee = fairFee(creator, currency, context.feeBps);
    const points = history.get(creator.id) ?? [];
    const median = tierMedianEngagement(creator.platform, creator.followers);
    return {
      id: creator.id,
      handle: creator.handle,
      displayName: creator.display_name,
      avatarUrl: creator.avatar_url ?? null,
      bio: creator.bio ?? null,
      platform: creator.platform,
      genres: creator.genres,
      audienceCountry: creator.audience_country,
      audienceShare: creator.audience_share,
      followers: creator.followers,
      avgViews: creator.avg_views,
      engagementRate: creator.engagement_rate,
      engagementVsTier: median > 0 ? Math.round((creator.engagement_rate / median) * 100) / 100 : 1,
      tier: followerTier(creator.followers).label,
      trend: trend(points.length > 0 ? points : [{ date: new Date().toISOString().slice(0, 10), followers: creator.followers, avgViews: creator.avg_views, engagementRate: creator.engagement_rate }]),
      followed: followed.has(creator.id),
      qualityScore: creator.quality_score ?? null,
      fairFee: {
        currency,
        suggestedMinor: fee.suggestedMinor,
        rangeLowMinor: fee.rangeLowMinor,
        rangeHighMinor: fee.rangeHighMinor,
        costMinor: fee.suggestedCostMinor,
        cpmMinor: fee.benchmarkCpmMinor,
      },
    };
  });
  return { cards, history };
}

async function allCreators(db: Queryable): Promise<CreatorRow[]> {
  return (await db.query<CreatorRow>('SELECT * FROM creators ORDER BY followers DESC')).rows;
}

/** Finds a creator by id, handle or name. A partial name is enough when only one creator fits. */
export function findCreator(creators: readonly CreatorRow[], reference: string): CreatorRow | null {
  const wanted = normalise(reference.replace(/^@/, ''));
  if (!wanted) return null;
  const exact = creators.find((creator) => creator.id === reference || normalise(creator.handle) === wanted || normalise(creator.display_name) === wanted);
  if (exact) return exact;
  const partial = creators.filter((creator) => normalise(creator.display_name).includes(wanted) || normalise(creator.handle).includes(wanted));
  if (partial.length === 1) return partial[0] as CreatorRow;
  // A first name that is not unique goes to the largest account with it, as a person would assume.
  const first = creators.filter((creator) => normalise(creator.display_name).split(' ')[0] === wanted);
  return first[0] ?? null;
}

/** Lower case, without accents or punctuation, so "Zoe" finds "Zoë" and "maya ortiz" finds "maya.ortiz". */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** What the model reads about a creator: the same facts as the card, without the picture. */
function brief(card: CreatorCard) {
  return {
    name: card.displayName,
    handle: card.handle,
    platform: card.platform,
    genres: card.genres,
    audience: `${Math.round(card.audienceShare * 100)}% in ${card.audienceCountry}`,
    followers: card.followers,
    typical_views: card.avgViews,
    engagement_rate: card.engagementRate,
    engagement_vs_tier_median: card.engagementVsTier,
    followers_4w: card.trend.followers4w,
    views_4w: card.trend.views4w,
    followers_12w: card.trend.followers12w,
    rising: card.trend.rising,
    followed_by_brand: card.followed,
    ...(card.misses ? { does_not_meet: card.misses } : {}),
    audience_quality:
      card.qualityScore === null
        ? 'not measured: figures are self-reported'
        : `${card.qualityScore} of 100${card.qualityScore < 50 ? '. WARNING: serious signs of inflated or weak engagement. Say so, and open the profile for the evidence.' : ''}`,
    fair_fee: `${card.fairFee.suggestedMinor / 100} ${card.fairFee.currency}`,
    bio: card.bio,
  };
}

/** What the measurement of a creator's posts found, in words. */
async function audienceFindings(db: Queryable, creator: CreatorRow) {
  const insights = await readInsights(db, creator, new Date());
  if (!insights.enough) return { measured: false, note: 'Too few posts to measure. The figures are what the creator typed.' };
  return {
    measured: true,
    score_of_100: insights.score,
    confidence: insights.confidence.level,
    warnings: insights.flags.map((flag) => `${flag.title}: ${flag.evidence}`),
    summary: insights.summary,
  };
}

/* ---------- The tools ---------- */

type Input<T extends ToolName> = z.infer<(typeof TOOL_INPUTS)[T]>;

/** Words of a request that say nothing about a subject. */
const GENERIC = new Set(
  'creator creators influencer influencers account accounts content video videos someone somebody anyone people person talent promote promoting advertise advertising campaign product brand our new make makes making who with for the and'.split(' '),
);

/** A word counts when it is a whole word of the text, or the start of one when it is long enough. */
const contains = (words: readonly string[], wanted: string): boolean => words.some((word) => word === wanted || (wanted.length >= 4 && word.startsWith(wanted)));

/** What the brand usually works in, from its campaigns; its own country otherwise. */
async function focusOf(context: ToolContext): Promise<{ genre: Genre | null; market: Market }> {
  const { rows } = await context.db.query<{ genre: Genre | null; market: Market | null }>(
    `SELECT (SELECT g FROM campaigns c, unnest(c.genres) AS g WHERE c.advertiser_id = $1 GROUP BY g ORDER BY count(*) DESC, g LIMIT 1) AS genre,
            (SELECT market FROM campaigns WHERE advertiser_id = $1 GROUP BY market ORDER BY count(*) DESC, market LIMIT 1) AS market`,
    [context.advertiserId],
  );
  const home = (MARKETS as readonly string[]).includes(context.advertiserCountry) ? (context.advertiserCountry as Market) : 'DE';
  return { genre: rows[0]?.genre ?? null, market: rows[0]?.market ?? home };
}

/** The best creators in the brand's usual field, for when a request names nothing to look for. */
export async function suggestForBrand(context: ToolContext, why: string, tool: ToolName = 'search_creators'): Promise<ToolResult> {
  const focus = await focusOf(context);
  const { cards } = await toCards(context, await allCreators(context.db));
  const ranked = rank(
    cards.map((card) => ({ card, topic: 0, topicMatches: true })),
    { ...(focus.genre ? { genres: [focus.genre] } : {}), markets: [focus.market] },
    3,
  );
  const field = `${focus.genre ? `${focus.genre} ` : ''}creators with an audience in ${countryName(focus.market)}`;
  const note = [why, `These are suggestions from your usual field, ${field}.`, noteFor(ranked)].filter(Boolean).join(' ');
  return {
    step: { tool, label: `${why} Showed the strongest ${field}.` },
    block: ranked.cards.length ? { type: 'creators', title: 'Suggestions for you', creators: ranked.cards, total: ranked.total, note } : null,
    summary: { note, creators: ranked.cards.map(brief) },
  };
}

export async function searchCreators(context: ToolContext, rawInput: Input<'search_creators'>): Promise<ToolResult> {
  // What the person said in so many words holds, even if a lookup was asked for without it.
  const input = { ...rawInput };
  const asked = context.asked ?? {};
  if (!input.similar_to) {
    input.platform ??= asked.platform;
    input.markets ??= asked.markets;
    input.min_followers ??= asked.min_followers;
    input.max_followers ??= asked.max_followers;
    input.rising_only ??= asked.rising_only;
  }

  const everyone = await allCreators(context.db);
  let similar: CreatorRow | null = null;
  const filter = { ...input };
  if (input.similar_to) {
    similar = findCreator(everyone, input.similar_to);
    if (similar) {
      // Similar means: same platform and audience, a shared genre, and a comparable size.
      filter.platform ??= similar.platform;
      filter.markets ??= [similar.audience_country];
      filter.genres ??= similar.genres;
      filter.min_followers ??= Math.round(similar.followers / 3);
      filter.max_followers ??= similar.followers * 3;
    }
  }

  // The topic layer: the request becomes a vector over the concept space and its words are
  // expanded with the vocabulary of the fields it activates, so a knife brief reaches cooks
  // whose bio never says "knife". Similarities come from pgvector where a vector is stored.
  const spoken = normalise(input.query ?? '')
    .split(' ')
    .filter((word) => word.length > 1 && !GENERIC.has(word));
  const about = spoken.join(' ');
  const queryVector = queryConceptVector(about);
  const words = [...new Set([...spoken, ...expandTerms(about)])];
  const similarities = await conceptSimilarities(context.db, queryVector, everyone);

  const { cards } = await toCards(
    context,
    everyone.filter((creator) => creator.id !== similar?.id),
  );
  const candidates = cards.map((card) => {
    const text = normalise(`${card.displayName} ${card.handle} ${card.bio ?? ''} ${card.genres.join(' ')}`).split(' ');
    const hits = words.filter((word) => contains(text, word)).length;
    const sim = similarities.get(card.id) ?? 0;
    return { card, topic: about ? hits + 3 * sim : 0, topicMatches: !about || hits > 0 || sim >= 0.2 };
  });

  const wanted: Wanted = {
    platform: filter.platform,
    markets: filter.markets,
    genres: filter.genres,
    topic: about || undefined,
    minFollowers: filter.min_followers,
    maxFollowers: filter.max_followers,
    minEngagement: filter.min_engagement_rate,
    aboveMedian: filter.engagement_above_tier_median,
    rising: filter.rising_only,
  };
  // A subject nobody has, and nothing else to go by: small unrelated accounts would only look like
  // an answer. The brand's own field is the better guess, and it is said that it is a guess.
  const nothingElse = !filter.platform && !filter.markets?.length && !filter.genres?.length && filter.min_followers === undefined && filter.max_followers === undefined && !similar;
  if (about && nothingElse && !candidates.some((candidate) => candidate.topicMatches)) {
    return suggestForBrand(context, `Nobody on the marketplace has anything about “${about}” on their profile.`);
  }
  const ranked = rank(candidates, wanted, input.limit ?? 6);

  const unknownLike = input.similar_to && !similar ? `There is no creator called “${input.similar_to}” on the marketplace, so this is a search without them.` : null;
  const note = [unknownLike, noteFor(ranked)].filter(Boolean).join(' ') || undefined;
  const what = describeFilter(filter, input.query, similar);
  const topics = topConcepts(queryVector).map((entry) => entry.id);
  const simOf = (id: string) => similarities.get(id) ?? 0;
  return {
    step: {
      tool: 'search_creators',
      label: `Searched creators${what ? `: ${what}` : ''}${topics.length ? ` (topics: ${topics.join(', ')})` : ''}. ${ranked.exact ? `${ranked.total} fit.` : 'Nobody meets every condition; showing the closest.'}`,
    },
    block: ranked.cards.length
      ? {
          type: 'creators',
          title: !ranked.exact ? 'Closest fits' : similar ? `Similar to ${similar.display_name}` : titleFor(filter, input.query),
          creators: ranked.cards,
          total: ranked.total,
          note,
        }
      : null,
    summary: {
      total: ranked.total,
      shown: ranked.cards.length,
      relaxed: !ranked.exact,
      note,
      expanded_terms: words,
      similar_to: similar?.display_name ?? (input.similar_to ? 'not found' : undefined),
      creators: ranked.cards.map((card) => ({
        ...brief(card),
        semantic_fit: Math.round(simOf(card.id) * 100),
        fit_concepts: topConcepts(creatorConceptVector({ genres: card.genres, bio: card.bio, displayName: card.displayName })).map((entry) => entry.id),
      })),
    },
  };
}

/** The creators whose names are nearest to a name that was not found. */
function namesLike(creators: readonly CreatorRow[], reference: string): CreatorRow[] {
  const wanted = normalise(reference.replace(/^@/, ''));
  return creators
    .map((creator) => {
      const name = normalise(creator.display_name);
      const score = Math.max(likeness(wanted, name), likeness(wanted, normalise(creator.handle)), likeness(wanted, name.split(' ')[0] ?? ''));
      return { creator, score };
    })
    .filter((entry) => entry.score >= 0.65)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((entry) => entry.creator);
}

/** The answer to a name nobody has: the names near it, or failing that, suggestions. Never nothing. */
async function notFound(context: ToolContext, tool: ToolName, reference: string, everyone: readonly CreatorRow[]): Promise<ToolResult> {
  const missing = `There is no creator called “${reference}” on the marketplace.`;
  const near = namesLike(everyone, reference);
  if (near.length === 0) {
    const result = await suggestForBrand(context, missing, tool);
    return { ...result, summary: { found: false, looked_for: reference, ...(result.summary as object) } };
  }
  const { cards } = await toCards(context, near);
  const note = `${missing} Did you mean ${cards.length === 1 ? 'this one' : 'one of these'}?`;
  return {
    step: { tool, label: `Looked for “${reference}”. Showed the closest ${cards.length === 1 ? 'name' : 'names'}.` },
    block: { type: 'creators', title: 'Closest names', creators: cards, total: cards.length, note },
    summary: { found: false, looked_for: reference, note, closest_names: cards.map(brief) },
  };
}

export async function getCreator(context: ToolContext, input: Input<'get_creator'>): Promise<ToolResult> {
  const everyone = await allCreators(context.db);
  const creator = findCreator(everyone, input.creator);
  if (!creator) return notFound(context, 'get_creator', input.creator, everyone);
  const { cards, history } = await toCards(context, [creator]);
  const card = cards[0] as CreatorCard;
  // A first name several people share: say which one this is, and who else there is.
  const wanted = normalise(input.creator.replace(/^@/, ''));
  const namesakes = everyone.filter((other) => other.id !== creator.id && normalise(other.display_name).split(' ')[0] === wanted);
  const note = namesakes.length
    ? `More than one creator is called ${input.creator}. This is the largest account; the others are ${namesakes.map((other) => `${other.display_name} (@${other.handle})`).join(', ')}.`
    : undefined;

  const together = await context.db.query<{ kind: 'campaign' | 'direct'; title: string; status: string; amount_minor: number; currency: string; at: Date }>(
    `SELECT 'campaign' AS kind, c.title, b.status, b.amount_minor, c.currency, coalesce(b.decided_at, b.placed_at) AS at
       FROM bids b JOIN campaigns c ON c.id = b.campaign_id
      WHERE c.advertiser_id = $1 AND b.creator_id = $2 AND b.status <> 'withdrawn' AND c.visibility = 'public'
     UNION ALL
     SELECT 'direct', d.title, d.status, coalesce(d.agreed_minor, d.counter_minor, d.fee_minor), d.currency, coalesce(d.decided_at, d.created_at)
       FROM direct_offers d WHERE d.advertiser_id = $1 AND d.creator_id = $2
      ORDER BY at DESC LIMIT 12`,
    [context.advertiserId, creator.id],
  );
  const past = together.rows.map((row) => ({
    kind: row.kind,
    title: row.title,
    // In words a brand uses: an accepted offer, not a "won" bid.
    status: row.status === 'won' ? 'accepted' : row.status === 'lost' ? 'not selected' : row.status,
    amountMinor: row.amount_minor,
    currency: row.currency,
    at: row.at.toISOString(),
  }));

  const series = sampleSeries(history.get(creator.id) ?? []).map((point) => ({ date: point.date, followers: point.followers, avgViews: point.avgViews }));
  return {
    step: { tool: 'get_creator', label: `Read ${creator.display_name}'s profile, their audience quality, their last twelve weeks and your history together.` },
    block: { type: 'profile', creator: card, series, history: past, note },
    summary: {
      found: true,
      note,
      creator: brief(card),
      audience_findings: await audienceFindings(context.db, creator),
      history_with_this_brand: past.map((entry) => `${entry.kind}: ${entry.title} (${entry.status}, ${entry.amountMinor / 100} ${entry.currency})`),
    },
  };
}

export async function compareCreators(context: ToolContext, input: Input<'compare_creators'>): Promise<ToolResult> {
  const everyone = await allCreators(context.db);
  const found: CreatorRow[] = [];
  const missing: string[] = [];
  for (const reference of input.creators) {
    const creator = findCreator(everyone, reference);
    if (creator && !found.some((other) => other.id === creator.id)) found.push(creator);
    else if (!creator) missing.push(reference);
  }
  const lost = missing.length ? `Not on the marketplace: ${missing.join(', ')}.` : undefined;
  if (found.length < 2) {
    // Not enough to compare: show who was found, and the names nearest to the others.
    const near = missing.flatMap((reference) => namesLike(everyone, reference));
    const show = [...new Map([...found, ...near].map((creator) => [creator.id, creator])).values()];
    if (show.length === 0) return notFound(context, 'compare_creators', missing.join(', ') || input.creators.join(', '), everyone);
    const { cards } = await toCards(context, show);
    const note = [lost, 'A comparison needs two creators. These are the ones that were found or have a similar name.'].filter(Boolean).join(' ');
    return {
      step: { tool: 'compare_creators', label: `Could not compare: ${missing.join(', ') || 'only one creator was named'}.` },
      block: { type: 'creators', title: 'Found', creators: cards, total: cards.length, note },
      summary: { note, creators: cards.map(brief), not_found: missing },
    };
  }
  const { cards } = await toCards(context, found);
  return {
    step: { tool: 'compare_creators', label: `Compared ${cards.map((card) => card.displayName).join(', ')}${lost ? `. ${lost}` : '.'}` },
    block: { type: 'comparison', creators: cards, note: lost },
    summary: { creators: cards.map(brief), not_found: missing },
  };
}

export async function risingCreators(context: ToolContext, rawInput: Input<'rising_creators'>): Promise<ToolResult> {
  const input = { ...rawInput };
  input.platform ??= context.asked?.platform;
  input.markets ??= context.asked?.markets;
  const { cards } = await toCards(context, await allCreators(context.db));
  const ranked = rank(
    cards.map((card) => ({ card, topic: 0, topicMatches: true })),
    { platform: input.platform, markets: input.markets, genres: input.genres, rising: true },
    input.limit ?? 6,
  );
  const note = noteFor(ranked) ?? undefined;
  const what = describeFilter(input, undefined, null);
  return {
    step: { tool: 'rising_creators', label: `Checked who is rising${what ? ` among ${what}` : ''}. ${ranked.exact ? `${ranked.total} found.` : 'Nobody meets every condition; showing the closest.'}` },
    block: ranked.cards.length ? { type: 'creators', title: ranked.exact ? 'Rising now' : 'Closest to rising', creators: ranked.cards, total: ranked.total, note } : null,
    summary: { total: ranked.total, relaxed: !ranked.exact, note, creators: ranked.cards.map(brief) },
  };
}

export async function watchlistSummary(context: ToolContext): Promise<ToolResult> {
  const { rows } = await context.db.query<CreatorRow>(
    `SELECT c.* FROM watchlist w JOIN creators c ON c.id = w.creator_id WHERE w.advertiser_id = $1 ORDER BY w.created_at`,
    [context.advertiserId],
  );
  if (rows.length === 0) {
    const result = await suggestForBrand(context, 'You do not follow anyone yet.', 'watchlist_summary');
    return { ...result, summary: { followed: 0, ...(result.summary as object) } };
  }
  const { cards } = await toCards(context, rows);
  cards.sort((a, b) => (b.trend.followers4w ?? 0) - (a.trend.followers4w ?? 0));
  return {
    step: { tool: 'watchlist_summary', label: `Read your watchlist: ${cards.length} creator${cards.length === 1 ? '' : 's'}.` },
    block: { type: 'watchlist', creators: cards },
    summary: { followed: cards.length, creators: cards.map(brief) },
  };
}

export async function draftDirectOffer(context: ToolContext, input: Input<'draft_direct_offer'>): Promise<ToolResult> {
  const everyone = await allCreators(context.db);
  const creator = findCreator(everyone, input.creator);
  if (!creator) return notFound(context, 'draft_direct_offer', input.creator, everyone);
  const brand = (await context.db.query<{ name: string }>('SELECT name FROM advertisers WHERE id = $1', [context.advertiserId])).rows[0]?.name ?? 'our brand';
  const { cards } = await toCards(context, [creator]);
  const card = cards[0] as CreatorCard;
  // The fee is in the currency the person named; otherwise in the brand's own.
  const currency = input.currency ?? card.fairFee.currency;
  const fair = currency === card.fairFee.currency ? card.fairFee.suggestedMinor : fairFee(creator, currency, context.feeBps).suggestedMinor;
  const about = input.about?.trim().replace(/\.$/, '') || 'our product';
  const first = creator.display_name.split(' ')[0];
  const where = creator.platform === 'tiktok' ? 'TikTok video' : 'Instagram Reel';
  const draft: OfferDraft = {
    creatorId: creator.id,
    creatorName: creator.display_name,
    title: clip(`${brand} x ${creator.display_name}: ${about}`, 120),
    brief: clip(
      `Hi ${first}, we would like to work with you on one ${where} about ${about}. ` +
        `Your ${creator.genres[0]} content is a good fit, which is why we are asking you directly and not opening this to everyone. ` +
        'Make it in your own style: 15 to 30 seconds, natural, no scripted lines. Say what you honestly think. ' +
        'Tell us if the fee or the timing does not work and name what would.',
      2000,
    ),
    type: 'product',
    currency,
    feeMinor: input.fee_minor ?? Math.max(100, Math.floor(fair / 100) * 100),
    answerInDays: 7,
  };
  return {
    step: { tool: 'draft_direct_offer', label: `Drafted a direct offer to ${creator.display_name}, priced from their fair fee. Nothing was sent.` },
    block: { type: 'offer_draft', draft, creator: card },
    summary: { draft, fair_fee: card.fairFee, note: 'This is a draft only. The person has to review and send it.' },
  };
}

export async function draftCampaignBrief(context: ToolContext, input: Input<'draft_campaign_brief'>): Promise<ToolResult> {
  const platform: Platform = input.platform ?? 'tiktok';
  const market: Market = input.market ?? ((MARKETS as readonly string[]).includes(context.advertiserCountry) ? (context.advertiserCountry as Market) : 'DE');
  const currency = brandCurrency(context.advertiserCountry);
  const genres = input.genres ?? [];
  const matching = (await allCreators(context.db)).filter(
    (creator) => creator.platform === platform && creator.audience_country === market && (genres.length === 0 || creator.genres.some((g) => genres.includes(g))),
  ).length;
  const about = input.about.trim().replace(/\.$/, '');
  const draft: BriefDraft = {
    title: clip(about.charAt(0).toUpperCase() + about.slice(1), 120),
    brief: clip(
      `Show ${about} in a 15 to 30 second ${platform === 'tiktok' ? 'TikTok video' : 'Reel'} that fits your usual content. ` +
        'Start with the moment you would actually use it, not with the packaging. One honest sentence about what you like and one about what you would change. ' +
        'Natural light, no scripted claims, and the product clearly visible for at least three seconds.',
      2000,
    ),
    type: 'product',
    platform,
    market,
    genres,
    targetCpmMinor: benchmarkCpmMinor(platform, market, currency),
    currency,
    matchingCreators: matching,
  };
  return {
    step: { tool: 'draft_campaign_brief', label: `Drafted a brief for ${platform === 'tiktok' ? 'TikTok' : 'Instagram'}, ${countryName(market)}. ${matching} creators would match. Nothing was published.` },
    block: { type: 'brief_draft', draft },
    summary: { draft, note: 'This is a draft only. The person has to review and publish it.' },
  };
}

/** Runs one tool by name, after checking its input against the tool's schema. */
export async function runTool(context: ToolContext, name: ToolName, rawInput: unknown): Promise<ToolResult> {
  switch (name) {
    case 'search_creators':
      return searchCreators(context, TOOL_INPUTS.search_creators.parse(rawInput));
    case 'get_creator':
      return getCreator(context, TOOL_INPUTS.get_creator.parse(rawInput));
    case 'compare_creators':
      return compareCreators(context, TOOL_INPUTS.compare_creators.parse(rawInput));
    case 'rising_creators':
      return risingCreators(context, TOOL_INPUTS.rising_creators.parse(rawInput));
    case 'watchlist_summary':
      return watchlistSummary(context);
    case 'draft_direct_offer':
      return draftDirectOffer(context, TOOL_INPUTS.draft_direct_offer.parse(rawInput));
    case 'draft_campaign_brief':
      return draftCampaignBrief(context, TOOL_INPUTS.draft_campaign_brief.parse(rawInput));
  }
}

/* ---------- Words ---------- */

const COUNTRY: Record<string, string> = { DE: 'Germany', FR: 'France', UK: 'the United Kingdom', US: 'the United States' };
export const countryName = (code: string): string => COUNTRY[code] ?? code;

function describeFilter(
  filter: { genres?: readonly string[]; markets?: readonly string[]; platform?: string; min_followers?: number; max_followers?: number; rising_only?: boolean; engagement_above_tier_median?: boolean; min_engagement_rate?: number },
  query: string | undefined,
  similar: CreatorRow | null,
): string {
  const parts: string[] = [];
  if (similar) parts.push(`similar to ${similar.display_name}`);
  if (query?.trim()) parts.push(`"${query.trim()}"`);
  if (filter.genres?.length) parts.push(filter.genres.join(' or '));
  if (filter.platform) parts.push(filter.platform === 'tiktok' ? 'TikTok' : 'Instagram');
  if (filter.markets?.length) parts.push(`audience in ${filter.markets.join(' or ')}`);
  if (filter.min_followers !== undefined && filter.max_followers !== undefined) parts.push(`${compact(filter.min_followers)} to ${compact(filter.max_followers)} followers`);
  else if (filter.min_followers !== undefined) parts.push(`${compact(filter.min_followers)} followers or more`);
  else if (filter.max_followers !== undefined) parts.push(`up to ${compact(filter.max_followers)} followers`);
  if (filter.min_engagement_rate !== undefined) parts.push(`engagement of ${Math.round(filter.min_engagement_rate * 1000) / 10}% or more`);
  if (filter.engagement_above_tier_median) parts.push('engagement above the median for their size');
  if (filter.rising_only) parts.push('rising');
  return parts.join(', ');
}

function titleFor(filter: { genres?: readonly string[]; rising_only?: boolean }, query: string | undefined): string {
  if (filter.rising_only) return 'Rising creators';
  if (filter.genres?.length === 1) return `${(filter.genres[0] as string).charAt(0).toUpperCase()}${(filter.genres[0] as string).slice(1)} creators`;
  if (query?.trim()) return `Creators for "${query.trim()}"`;
  return 'Creators';
}

function compact(value: number): string {
  if (value >= 1_000_000) return `${Math.round(value / 100_000) / 10}M`;
  if (value >= 1_000) return `${Math.round(value / 100) / 10}K`;
  return String(value);
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** The cost per 1,000 expected views a fee comes to for this creator, platform fee included. */
export function feeCpmMinor(card: CreatorCard, feeBps: number): number | null {
  const views = card.avgViews * card.audienceShare;
  return views > 0 ? Math.round((costMinor(card.fairFee.suggestedMinor, feeBps) * 1000) / views) : null;
}
