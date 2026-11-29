import {
  MIN_BID_MINOR,
  QUALITY_MAX,
  QUALITY_MIN,
  QUALITY_SENSITIVITY,
  SELF_REPORTED_QUALITY_MAX,
  SUGGESTED_RANGE_SPREAD,
  tierMedianEngagement,
} from './benchmarks';
import type { CampaignTerms, CreatorProfile } from './types';

/**
 * Pricing in one paragraph.
 *
 * The advertiser buys expected in-market views. A creator's value to a campaign is
 * `expectedViews * qualityFactor`. The advertiser's target CPM turns that value into a suggested
 * price, the max CPM and the per-creator cap turn it into a ceiling, and every bid is judged by
 * the same number: what the advertiser pays per 1,000 quality-adjusted views.
 *
 * All money is an integer in minor units. Rounding always goes against the bid, so a bid that is
 * accepted here can never break the max CPM or the cap later.
 */

export interface CreatorValue {
  /** Average views per post that land in the campaign's market. */
  expectedViews: number;
  /** Engagement against the median of the creator's platform and follower tier, clamped. */
  qualityFactor: number;
  tierMedianEngagement: number;
}

export function creatorValue(creator: CreatorProfile): CreatorValue {
  const median = tierMedianEngagement(creator.platform, creator.followers);
  const ratio = median > 0 ? creator.engagementRate / median : 1;
  return {
    expectedViews: Math.round(creator.avgViews * creator.audienceShare),
    // Half of the distance from the median counts. Engagement matters, but a creator with twice
    // the median rate is not worth twice the price per view.
    // Self-reported engagement cannot earn a bonus: see SELF_REPORTED_QUALITY_MAX.
    qualityFactor: round2(
      clamp(1 + QUALITY_SENSITIVITY * (ratio - 1), QUALITY_MIN, creator.figuresSource === 'self_reported' ? SELF_REPORTED_QUALITY_MAX : QUALITY_MAX),
    ),
    tierMedianEngagement: median,
  };
}

export function feeMinor(amountMinor: number, feeBps: number): number {
  return Math.round((amountMinor * feeBps) / 10_000);
}

/** What the advertiser pays for a bid: the creator's price plus the platform fee. */
export function costMinor(amountMinor: number, feeBps: number): number {
  return amountMinor + feeMinor(amountMinor, feeBps);
}

/** The largest creator price whose cost, fee included, stays within `maxCostMinor`. */
export function netFromCostMinor(maxCostMinor: number, feeBps: number): number {
  if (maxCostMinor <= 0) return 0;
  let amount = Math.floor((maxCostMinor * 10_000) / (10_000 + feeBps));
  while (amount > 0 && costMinor(amount, feeBps) > maxCostMinor) amount -= 1;
  while (costMinor(amount + 1, feeBps) <= maxCostMinor) amount += 1;
  return amount;
}

/** The most one creator may cost, so that the budget reaches at least `minCreators` creators. */
export function perCreatorCapMinor(terms: Pick<CampaignTerms, 'budgetMinor' | 'minCreators'>): number {
  return Math.floor(terms.budgetMinor / Math.max(1, terms.minCreators));
}

/** Cost at which a creator delivers exactly `cpmMinor` per 1,000 quality-adjusted views. */
function costAtCpmMinor(cpmMinor: number, value: CreatorValue): number {
  return Math.floor((cpmMinor * value.expectedViews * value.qualityFactor) / 1000);
}

export interface Quote extends CreatorValue {
  /** Creator price that meets the advertiser's target CPM exactly. */
  suggestedMinor: number;
  rangeLowMinor: number;
  rangeHighMinor: number;
  /** Highest creator price that can still win. */
  ceilingMinor: number;
  /** Which rule sets the ceiling. */
  ceilingReason: 'max_cpm' | 'creator_cap';
  /** False when even the smallest allowed bid would break the ceiling. */
  biddable: boolean;
}

export function quote(terms: CampaignTerms, creator: CreatorProfile): Quote {
  const value = creatorValue(creator);
  const cap = perCreatorCapMinor(terms);
  const costAtMax = costAtCpmMinor(terms.maxCpmMinor, value);
  const ceilingCost = Math.min(costAtMax, cap);
  const ceilingMinor = netFromCostMinor(ceilingCost, terms.feeBps);

  const suggestedCost = Math.min(costAtCpmMinor(terms.targetCpmMinor, value), ceilingCost);
  const suggestedMinor = netFromCostMinor(suggestedCost, terms.feeBps);

  return {
    ...value,
    suggestedMinor,
    // The range is shown to people, so it is in whole currency units. Rounding down keeps the
    // upper end under the ceiling.
    rangeLowMinor: wholeUnits(suggestedMinor * (1 - SUGGESTED_RANGE_SPREAD)),
    rangeHighMinor: wholeUnits(Math.min(suggestedMinor * (1 + SUGGESTED_RANGE_SPREAD), ceilingMinor)),
    ceilingMinor,
    ceilingReason: cap < costAtMax ? 'creator_cap' : 'max_cpm',
    biddable: ceilingMinor >= MIN_BID_MINOR,
  };
}

export type BidVerdict = 'at_or_below_target' | 'above_target' | 'above_max_cpm' | 'above_creator_cap' | 'below_minimum';

export interface BidEvaluation {
  amountMinor: number;
  feeMinor: number;
  /** What the advertiser pays. */
  costMinor: number;
  /** Cost per 1,000 expected views, before the quality adjustment. */
  cpmMinor: number;
  /** Cost per 1,000 quality-adjusted views. Bids are ranked by this number, lowest first. */
  adjustedCpm: number;
  verdict: BidVerdict;
  /** True when the bid is allowed to compete. */
  acceptable: boolean;
}

export function evaluateBid(
  terms: Pick<CampaignTerms, 'budgetMinor' | 'minCreators' | 'targetCpmMinor' | 'maxCpmMinor' | 'feeBps'>,
  value: Pick<CreatorValue, 'expectedViews' | 'qualityFactor'>,
  amountMinor: number,
): BidEvaluation {
  const fee = feeMinor(amountMinor, terms.feeBps);
  const cost = amountMinor + fee;
  const adjustedViews = value.expectedViews * value.qualityFactor;
  const adjustedCpm = adjustedViews > 0 ? (cost * 1000) / adjustedViews : Number.POSITIVE_INFINITY;
  const cpmMinor = value.expectedViews > 0 ? Math.round((cost * 1000) / value.expectedViews) : 0;

  let verdict: BidVerdict;
  if (amountMinor < MIN_BID_MINOR) verdict = 'below_minimum';
  else if (cost > perCreatorCapMinor(terms)) verdict = 'above_creator_cap';
  else if (adjustedCpm > terms.maxCpmMinor) verdict = 'above_max_cpm';
  else if (adjustedCpm > terms.targetCpmMinor) verdict = 'above_target';
  else verdict = 'at_or_below_target';

  return {
    amountMinor,
    feeMinor: fee,
    costMinor: cost,
    cpmMinor,
    adjustedCpm,
    verdict,
    acceptable: verdict === 'at_or_below_target' || verdict === 'above_target',
  };
}

/**
 * The same judgement as `evaluateBid`, made from a quote alone.
 *
 * A creator must not learn the campaign budget, so the browser never receives the terms that
 * `evaluateBid` needs. The quote already contains their consequence: the ceiling. This lets the
 * bid form react while the creator types, with the rules still defined in one place. The server
 * always runs `evaluateBid` again before it stores a bid.
 */
export function evaluateAgainstQuote(
  q: Pick<Quote, 'expectedViews' | 'qualityFactor' | 'ceilingMinor' | 'ceilingReason'>,
  terms: Pick<CampaignTerms, 'targetCpmMinor' | 'feeBps'>,
  amountMinor: number,
): BidEvaluation {
  const fee = feeMinor(amountMinor, terms.feeBps);
  const cost = amountMinor + fee;
  const adjustedViews = q.expectedViews * q.qualityFactor;
  const adjustedCpm = adjustedViews > 0 ? (cost * 1000) / adjustedViews : Number.POSITIVE_INFINITY;

  let verdict: BidVerdict;
  if (amountMinor < MIN_BID_MINOR) verdict = 'below_minimum';
  else if (amountMinor > q.ceilingMinor) verdict = q.ceilingReason === 'creator_cap' ? 'above_creator_cap' : 'above_max_cpm';
  else if (adjustedCpm > terms.targetCpmMinor) verdict = 'above_target';
  else verdict = 'at_or_below_target';

  return {
    amountMinor,
    feeMinor: fee,
    costMinor: cost,
    cpmMinor: q.expectedViews > 0 ? Math.round((cost * 1000) / q.expectedViews) : 0,
    adjustedCpm,
    verdict,
    acceptable: verdict === 'at_or_below_target' || verdict === 'above_target',
  };
}

/** Rounds an amount in minor units down to a whole currency unit. */
export function wholeUnits(amountMinor: number): number {
  return Math.floor(amountMinor / 100) * 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
