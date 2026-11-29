import type { Currency, Market, Platform } from './types';

/**
 * Every number in this file is an assumption, not measured data.
 *
 * They are set inside the ranges that public 2026 benchmark reports give (see the README for
 * sources). Those reports disagree with each other by a factor of up to four, so the values are
 * kept in one place where they are easy to replace with the platform's own data.
 */

/** Platform fee added on top of a creator's bid, in basis points. */
export const DEFAULT_FEE_BPS = 1500;

/** Quote range shown to creators: suggested price plus and minus this share. */
export const SUGGESTED_RANGE_SPREAD = 0.2;

/** Bounds of the engagement quality factor. */
export const QUALITY_MIN = 0.8;
export const QUALITY_MAX = 1.2;
/**
 * The most the factor can be while a creator's figures are their own word. An engagement rate
 * nobody has checked may lower a price, because the creator has no reason to understate it, but
 * it may not raise one. The bonus is earned once the figures are measured from posts.
 */
export const SELF_REPORTED_QUALITY_MAX = 1;
/** How strongly engagement moves the factor: 0.5 means half of the relative distance from the median. */
export const QUALITY_SENSITIVITY = 0.5;

/**
 * A creator whose fair price is more than this many times the limit per creator is not matched.
 * They could only take part far under their value, which helps neither side.
 */
export const OVERSIZE_FACTOR = 2;

/** Smallest bid the marketplace accepts, in minor units. */
export const MIN_BID_MINOR = 100;

export const FOLLOWER_TIERS = [
  { id: 'nano', label: '1K to 10K', min: 0 },
  { id: 'micro', label: '10K to 50K', min: 10_000 },
  { id: 'mid', label: '50K to 500K', min: 50_000 },
  { id: 'macro', label: '500K to 1M', min: 500_000 },
  { id: 'mega', label: '1M+', min: 1_000_000 },
] as const;
export type FollowerTierId = (typeof FOLLOWER_TIERS)[number]['id'];

/** Median engagement rate (by reach) for a platform and follower tier. */
const ENGAGEMENT_MEDIAN: Record<Platform, Record<FollowerTierId, number>> = {
  tiktok: { nano: 0.081, micro: 0.08, mid: 0.074, macro: 0.074, mega: 0.076 },
  instagram: { nano: 0.079, micro: 0.062, mid: 0.053, macro: 0.045, mega: 0.045 },
};

/** A typical cost per 1,000 views in EUR minor units, used as the default target CPM. */
const BENCHMARK_CPM_EUR_MINOR: Record<Platform, Record<Market, number>> = {
  tiktok: { DE: 1200, FR: 1100, UK: 1400, US: 1600 },
  instagram: { DE: 1500, FR: 1400, UK: 1700, US: 2000 },
};

/** Static rates. A real system would take them from a rates provider and store the rate used. */
const UNITS_PER_EUR: Record<Currency, number> = { EUR: 1, USD: 1.08 };

export function followerTier(followers: number): (typeof FOLLOWER_TIERS)[number] {
  let tier: (typeof FOLLOWER_TIERS)[number] = FOLLOWER_TIERS[0];
  for (const candidate of FOLLOWER_TIERS) {
    if (followers >= candidate.min) tier = candidate;
  }
  return tier;
}

export function tierMedianEngagement(platform: Platform, followers: number): number {
  return ENGAGEMENT_MEDIAN[platform][followerTier(followers).id];
}

export function benchmarkCpmMinor(platform: Platform, market: Market, currency: Currency): number {
  return convertMinor(BENCHMARK_CPM_EUR_MINOR[platform][market], 'EUR', currency);
}

/** Indicative conversion for display only. Marketplace decisions never cross currencies. */
export function convertMinor(amountMinor: number, from: Currency, to: Currency): number {
  if (from === to) return amountMinor;
  return Math.round((amountMinor / UNITS_PER_EUR[from]) * UNITS_PER_EUR[to]);
}
