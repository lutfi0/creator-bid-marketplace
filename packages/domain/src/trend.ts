import { followerTier, type FollowerTierId } from './benchmarks';

/**
 * Growth, read from a creator's dated figures.
 *
 * "Rising" has to mean the same thing for an account of 8,000 followers and one of 800,000. A
 * small account gains ten percent in a good week; a large one that gains three percent in a month
 * has added more people than the small one has in total. So the threshold on followers depends on
 * the creator's size tier, and views have to move with it: followers that arrive without views are
 * what bought followers look like.
 *
 * The rule, in one place:
 *   rising = followers over 4 weeks >= the tier's threshold
 *        and typical views over 4 weeks >= +10%
 *        and followers over 12 weeks > 0 (the month is not a rebound from a fall)
 *
 * Every number here is an assumption, kept together so it is easy to replace.
 */

export interface TrendPoint {
  /** ISO date, YYYY-MM-DD. */
  date: string;
  followers: number;
  avgViews: number;
  engagementRate: number;
}

/** Follower growth over four weeks that counts as rising, by size tier. */
export const RISING_FOLLOWER_GROWTH: Record<FollowerTierId, number> = {
  nano: 0.12,
  micro: 0.08,
  mid: 0.05,
  macro: 0.03,
  mega: 0.02,
};

/** Growth of typical views over four weeks that has to come with it. */
export const RISING_VIEWS_GROWTH = 0.1;

/** A fall of followers or views over four weeks beyond this is reported as falling. */
export const FALLING_THRESHOLD = -0.03;

export type TrendDirection = 'rising' | 'up' | 'flat' | 'down';

export interface Trend {
  /** Relative change, 0.05 = +5%. Null when the history does not reach back that far. */
  followers4w: number | null;
  followers12w: number | null;
  views4w: number | null;
  views12w: number | null;
  /** Change of the engagement rate in percentage points over four weeks. */
  engagement4w: number | null;
  direction: TrendDirection;
  rising: boolean;
  /** The follower growth this creator's tier needs to count as rising. */
  risingThreshold: number;
  /** How many dated points the trend is read from. */
  points: number;
}

const DAY_MS = 86_400_000;

/** The trend at the newest point of `history`. The order of `history` does not matter. */
export function trend(history: readonly TrendPoint[]): Trend {
  const points = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const latest = points[points.length - 1];
  const threshold = RISING_FOLLOWER_GROWTH[followerTier(latest?.followers ?? 0).id];
  if (!latest) {
    return { followers4w: null, followers12w: null, views4w: null, views12w: null, engagement4w: null, direction: 'flat', rising: false, risingThreshold: threshold, points: 0 };
  }

  const at4 = pointBefore(points, latest, 28);
  const at12 = pointBefore(points, latest, 84);
  const followers4w = at4 ? change(at4.followers, latest.followers) : null;
  const followers12w = at12 ? change(at12.followers, latest.followers) : null;
  const views4w = at4 ? change(at4.avgViews, latest.avgViews) : null;
  const views12w = at12 ? change(at12.avgViews, latest.avgViews) : null;
  const engagement4w = at4 ? round4(latest.engagementRate - at4.engagementRate) : null;

  const rising =
    followers4w !== null &&
    views4w !== null &&
    followers4w >= threshold &&
    views4w >= RISING_VIEWS_GROWTH &&
    // With less than twelve weeks of history, four good weeks are enough.
    (followers12w === null || followers12w > 0);

  let direction: TrendDirection = 'flat';
  if (rising) direction = 'rising';
  else if (followers4w !== null && views4w !== null) {
    if (followers4w <= FALLING_THRESHOLD || views4w <= FALLING_THRESHOLD * 3) direction = 'down';
    else if (followers4w >= threshold / 2 || views4w >= RISING_VIEWS_GROWTH) direction = 'up';
  }

  return { followers4w, followers12w, views4w, views12w, engagement4w, direction, rising, risingThreshold: threshold, points: points.length };
}

/**
 * The newest point that is at least `days` old, seen from `latest`. A history with gaps still
 * gives an answer: the comparison is then with an older point, never with a newer one.
 */
function pointBefore(points: readonly TrendPoint[], latest: TrendPoint, days: number): TrendPoint | null {
  const limit = Date.parse(latest.date) - days * DAY_MS;
  let found: TrendPoint | null = null;
  for (const point of points) {
    if (Date.parse(point.date) <= limit) found = point;
  }
  return found;
}

function change(before: number, after: number): number | null {
  if (before <= 0) return null;
  return round4((after - before) / before);
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
