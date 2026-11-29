import { evaluateBid, type BidEvaluation } from './pricing';
import type { CampaignTerms } from './types';

/**
 * Closing picks winners for one campaign. It is a pure function: the same bids always give the
 * same result, which is what makes the scheduled job safe to run again.
 *
 * Rule: sort acceptable bids by cost per 1,000 quality-adjusted views, cheapest first, and accept
 * each one that still fits in the remaining budget. A bid that does not fit is skipped and the
 * next one is tried. Winners are paid what they bid.
 */

export interface ClosingBid {
  id: string;
  amountMinor: number;
  /** Snapshot taken when the bid was placed, so a later profile edit cannot change a standing bid. */
  expectedViews: number;
  qualityFactor: number;
  /** ISO timestamp of the last change to the bid. Earlier wins a tie. */
  placedAt: string;
}

export type LossReason = 'above_max_cpm' | 'above_creator_cap' | 'below_minimum' | 'exceeds_remaining_budget';

export interface BidOutcome extends BidEvaluation {
  bidId: string;
  /** Position in the evaluation order, starting at 1. */
  rank: number;
  status: 'won' | 'lost';
  lossReason: LossReason | null;
}

export interface ClosingResult {
  outcomes: BidOutcome[];
  winners: number;
  /** What the advertiser is charged: payouts plus fees. */
  spentMinor: number;
  payoutMinor: number;
  feeMinor: number;
  /** Budget that was not used and goes back to the advertiser. */
  refundMinor: number;
  expectedViews: number;
  /** Spent per 1,000 expected views across all winners. Null when nobody won. */
  blendedCpmMinor: number | null;
  /**
   * Spent per 1,000 quality-adjusted views across all winners: the measure each bid is ranked by,
   * and the one to hold against the target CPM. Null when nobody won.
   */
  effectiveCpmMinor: number | null;
  /** True when fewer creators won than the advertiser asked for. */
  belowMinCreators: boolean;
}

type ClosingTerms = Pick<CampaignTerms, 'budgetMinor' | 'minCreators' | 'targetCpmMinor' | 'maxCpmMinor' | 'feeBps'>;

/**
 * What the winners cost per 1,000 quality-adjusted views. Rounded up, so that a result a fraction
 * above the target is never shown as meeting it.
 */
export function effectiveCpmMinor(spentMinor: number, winners: readonly Pick<ClosingBid, 'expectedViews' | 'qualityFactor'>[]): number | null {
  const adjustedViews = winners.reduce((sum, winner) => sum + winner.expectedViews * winner.qualityFactor, 0);
  // The small allowance keeps floating point noise from rounding an exact value up.
  return adjustedViews > 0 ? Math.ceil((spentMinor * 1000) / adjustedViews - 1e-6) : null;
}

export function selectWinners(terms: ClosingTerms, bids: readonly ClosingBid[]): ClosingResult {
  const evaluated = bids.map((bid) => ({ bid, evaluation: evaluateBid(terms, bid, bid.amountMinor) }));

  evaluated.sort(
    (a, b) =>
      Number(b.evaluation.acceptable) - Number(a.evaluation.acceptable) ||
      a.evaluation.adjustedCpm - b.evaluation.adjustedCpm ||
      a.bid.placedAt.localeCompare(b.bid.placedAt) ||
      a.bid.id.localeCompare(b.bid.id),
  );

  let remaining = terms.budgetMinor;
  let payoutMinor = 0;
  let fee = 0;
  let expectedViews = 0;
  let winners = 0;

  const outcomes = evaluated.map(({ bid, evaluation }, index): BidOutcome => {
    let lossReason: LossReason | null = null;
    if (!evaluation.acceptable) lossReason = evaluation.verdict as LossReason;
    else if (evaluation.costMinor > remaining) lossReason = 'exceeds_remaining_budget';

    if (lossReason === null) {
      remaining -= evaluation.costMinor;
      payoutMinor += evaluation.amountMinor;
      fee += evaluation.feeMinor;
      expectedViews += bid.expectedViews;
      winners += 1;
    }
    return { ...evaluation, bidId: bid.id, rank: index + 1, status: lossReason === null ? 'won' : 'lost', lossReason };
  });

  const spentMinor = payoutMinor + fee;
  const won = new Set(outcomes.filter((outcome) => outcome.status === 'won').map((outcome) => outcome.bidId));
  return {
    outcomes,
    winners,
    spentMinor,
    payoutMinor,
    feeMinor: fee,
    refundMinor: terms.budgetMinor - spentMinor,
    expectedViews,
    blendedCpmMinor: expectedViews > 0 ? Math.round((spentMinor * 1000) / expectedViews) : null,
    effectiveCpmMinor: effectiveCpmMinor(spentMinor, bids.filter((bid) => won.has(bid.id))),
    belowMinCreators: winners < terms.minCreators,
  };
}
