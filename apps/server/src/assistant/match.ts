import type { CreatorCard } from './tools';

/**
 * Who to show for a request.
 *
 * Two promises, kept here and not left to a language model:
 *
 * - Only the best are shown. Creators who meet every condition are shown and nobody else is added
 *   to fill the list, so the answer may be a single person.
 * - The list is never silently empty and never silently wrong. When nobody meets every condition,
 *   the closest ones are shown and each says which condition it does not meet.
 */

/** The conditions of a request. */
export interface Wanted {
  platform?: string;
  markets?: readonly string[];
  genres?: readonly string[];
  /** The words of the request that describe a subject. */
  topic?: string;
  minFollowers?: number;
  maxFollowers?: number;
  minEngagement?: number;
  aboveMedian?: boolean;
  rising?: boolean;
}

export interface Candidate {
  card: CreatorCard;
  /** How strongly the creator matches the words of the request, 0 when there are none. */
  topic: number;
  topicMatches: boolean;
}

export interface Miss {
  text: string;
  /** How much this difference matters: the closest creator has the smallest total. */
  weight: number;
}

export interface Ranked {
  cards: CreatorCard[];
  /** How many qualify in total, of which `cards` may be the first few. */
  total: number;
  /** True when everyone shown meets every condition. */
  exact: boolean;
  /** Accounts that qualify but were left out because their audience looks weak. */
  leftOutWeak: number;
  /** True when only weak accounts qualify, so they are shown, with the warning. */
  onlyWeak: boolean;
}

export const isWeak = (card: CreatorCard): boolean => card.qualityScore !== null && card.qualityScore < 50;

const COUNTRY: Record<string, string> = { DE: 'Germany', FR: 'France', UK: 'the United Kingdom', US: 'the United States' };
const platformName = (platform: string): string => (platform === 'tiktok' ? 'TikTok' : 'Instagram');
const short = (value: number): string => (value >= 1_000_000 ? `${Math.round(value / 100_000) / 10}M` : value >= 1_000 ? `${Math.round(value / 100) / 10}K` : String(value));
const percent = (fraction: number): string => `${Math.round(fraction * 1000) / 10}%`;
const signed = (change: number | null): string => (change === null ? 'unknown' : `${change >= 0 ? '+' : ''}${percent(change)}`);
const genreName = (genre: string): string => genre.charAt(0).toUpperCase() + genre.slice(1);

/** How far from a size limit, as a factor: twice too small and twice too large count the same. */
const distance = (value: number, limit: number): number => Math.min(3, Math.abs(Math.log2(Math.max(1, value) / Math.max(1, limit))));

/** Every condition of the request that a creator does not meet. */
export function misses(candidate: Candidate, wanted: Wanted): Miss[] {
  // What somebody makes matters most, then the platform, then the country: a gaming brief is
  // better served by a gaming creator abroad than by a local musician.
  const { card } = candidate;
  const out: Miss[] = [];
  if (wanted.platform && card.platform !== wanted.platform) out.push({ text: `On ${platformName(card.platform)}, not ${platformName(wanted.platform)}`, weight: 6 });
  if (wanted.markets?.length && !wanted.markets.includes(card.audienceCountry))
    out.push({ text: `Audience mainly in ${COUNTRY[card.audienceCountry] ?? card.audienceCountry}`, weight: 5 });
  if (wanted.genres?.length && !card.genres.some((genre) => wanted.genres?.includes(genre)))
    out.push({ text: `Makes ${card.genres.map(genreName).join(' and ')}, not ${wanted.genres.map(genreName).join(' or ')}`, weight: 8 });
  if (wanted.topic && !candidate.topicMatches) out.push({ text: `Nothing on their profile about “${wanted.topic}”`, weight: 4 });
  if (wanted.minFollowers !== undefined && card.followers < wanted.minFollowers)
    out.push({ text: `${short(card.followers)} followers, under ${short(wanted.minFollowers)}`, weight: 1 + distance(card.followers, wanted.minFollowers) });
  if (wanted.maxFollowers !== undefined && card.followers > wanted.maxFollowers)
    out.push({ text: `${short(card.followers)} followers, over ${short(wanted.maxFollowers)}`, weight: 1 + distance(card.followers, wanted.maxFollowers) });
  if (wanted.minEngagement !== undefined && card.engagementRate < wanted.minEngagement)
    out.push({ text: `Engagement ${percent(card.engagementRate)}, under ${percent(wanted.minEngagement)}`, weight: 1.5 });
  if (wanted.aboveMedian && card.engagementVsTier <= 1) out.push({ text: 'Engagement not above the median for their size', weight: 1.5 });
  if (wanted.rising && !card.trend.rising) {
    // The nearer to the rule, the smaller the difference.
    const nearness = Math.max(0, Math.min(1, (card.trend.followers4w ?? 0) / card.trend.risingThreshold));
    out.push({ text: `Not rising: followers ${signed(card.trend.followers4w)} in four weeks`, weight: 2 - 0.9 * nearness });
  }
  return out;
}

/** What makes one fitting creator a better suggestion than another. */
function merit({ card, topic }: Candidate, wanted: Wanted): number {
  const mainGenre = wanted.genres?.length && wanted.genres.includes(card.genres[0]!) ? 1 : 0;
  return (
    2 * topic +
    mainGenre +
    Math.min(1.5, card.engagementVsTier) +
    (card.qualityScore ?? 50) / 100 +
    card.audienceShare / 2 +
    Math.log10(Math.max(10, card.avgViews)) / 10
  );
}

export function rank(candidates: readonly Candidate[], wanted: Wanted, limit: number): Ranked {
  const judged = candidates.map((candidate) => {
    const differences = misses(candidate, wanted);
    return { candidate, differences, penalty: differences.reduce((sum, miss) => sum + miss.weight, 0) };
  });
  if (judged.length === 0) return { cards: [], total: 0, exact: true, leftOutWeak: 0, onlyWeak: false };

  const smallest = Math.min(...judged.map((entry) => entry.penalty));
  const exact = smallest === 0;
  // Meeting everything, or as near as the nearest.
  let pool = judged.filter((entry) => entry.penalty <= smallest + (exact ? 0 : 0.5));

  const healthy = pool.filter((entry) => !isWeak(entry.candidate.card));
  const leftOutWeak = healthy.length > 0 ? pool.length - healthy.length : 0;
  const onlyWeak = healthy.length === 0;
  if (!onlyWeak) pool = healthy;

  // With words to match, creators far behind the best match are not "also suitable".
  if (wanted.topic && exact) {
    const best = Math.max(...pool.map((entry) => entry.candidate.topic));
    pool = pool.filter((entry) => entry.candidate.topic >= best * 0.5);
  }

  const growth = (card: CreatorCard) => (card.trend.followers4w ?? 0) / card.trend.risingThreshold;
  pool.sort((a, b) =>
    wanted.rising && exact
      ? growth(b.candidate.card) - growth(a.candidate.card)
      : a.penalty - b.penalty || merit(b.candidate, wanted) - merit(a.candidate, wanted),
  );

  const shown = pool.slice(0, exact ? limit : Math.min(limit, 3));
  return {
    cards: shown.map((entry) => (entry.differences.length ? { ...entry.candidate.card, misses: entry.differences.map((miss) => miss.text) } : entry.candidate.card)),
    total: pool.length,
    exact,
    leftOutWeak,
    onlyWeak,
  };
}

/** What the brand has to be told about a list, or null when there is nothing to add. */
export function noteFor(ranked: Ranked): string | null {
  const parts: string[] = [];
  if (!ranked.exact) {
    parts.push(
      ranked.cards.length === 1
        ? 'Nobody on the marketplace meets every condition. This is the closest, and the card says what differs.'
        : 'Nobody on the marketplace meets every condition. These are the closest, and each card says what differs.',
    );
  }
  if (ranked.leftOutWeak > 0)
    parts.push(
      `${ranked.leftOutWeak === 1 ? 'One more account fits' : `${ranked.leftOutWeak} more accounts fit`} but ${ranked.leftOutWeak === 1 ? 'was' : 'were'} left out: the audience quality is weak.`,
    );
  if (ranked.onlyWeak) parts.push('Every account here has weak audience quality. Read the evidence before you make an offer.');
  return parts.length ? parts.join(' ') : null;
}

/** How alike two names are, from 0 to 1, by the number of single-letter changes between them. */
export function likeness(a: string, b: string): number {
  if (!a || !b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j]!;
      row[j] = Math.min(above + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return 1 - row[b.length]! / Math.max(a.length, b.length);
}
