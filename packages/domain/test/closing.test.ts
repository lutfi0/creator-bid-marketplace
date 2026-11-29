import { describe, expect, it } from 'vitest';
import { perCreatorCapMinor, selectWinners, type ClosingBid } from '../src';

const terms = { budgetMinor: 100_000, minCreators: 2, targetCpmMinor: 1500, maxCpmMinor: 1800, feeBps: 1500 };

function bid(id: string, amountMinor: number, expectedViews: number, extra: Partial<ClosingBid> = {}): ClosingBid {
  return { id, amountMinor, expectedViews, qualityFactor: 1, placedAt: '2026-11-27T10:00:00.000Z', ...extra };
}

describe('selectWinners', () => {
  it('returns the whole budget when there are no bids', () => {
    const result = selectWinners(terms, []);
    expect(result.winners).toBe(0);
    expect(result.spentMinor).toBe(0);
    expect(result.refundMinor).toBe(terms.budgetMinor);
    expect(result.blendedCpmMinor).toBeNull();
    expect(result.effectiveCpmMinor).toBeNull();
    expect(result.belowMinCreators).toBe(true);
  });

  it('accepts the cheapest cost per adjusted view first', () => {
    const result = selectWinners(terms, [bid('a', 30_000, 30_000), bid('b', 20_000, 30_000), bid('c', 25_000, 30_000)]);
    expect(result.outcomes.map((o) => o.bidId)).toEqual(['b', 'c', 'a']);
  });

  it('reports the winners at the same adjusted cost the ranking uses', () => {
    // 23,000 with the fee for 20,000 views is 11.50 per 1,000. With a factor of 0.8 the same offer
    // is 14.38 per 1,000 adjusted views, which is above a target of 14.00 although 11.50 is not.
    const result = selectWinners({ ...terms, targetCpmMinor: 1400 }, [bid('a', 20_000, 20_000, { qualityFactor: 0.8 })]);
    expect(result.blendedCpmMinor).toBe(1150);
    expect(result.effectiveCpmMinor).toBe(1438);
  });

  it('lets engagement quality move a bid up the order', () => {
    const result = selectWinners(terms, [
      bid('plain', 20_000, 30_000),
      bid('engaged', 21_000, 30_000, { qualityFactor: 1.2 }),
    ]);
    expect(result.outcomes[0]?.bidId).toBe('engaged');
  });

  it('skips a bid that does not fit and still fills the budget with a later one', () => {
    // Costs with the 15% fee: 46,000 + 46,000 leaves 8,000. The third bid costs 34,500 and is
    // skipped, the fourth costs 6,900 and fits.
    const result = selectWinners({ ...terms, maxCpmMinor: 5000 }, [
      bid('a', 40_000, 40_000),
      bid('b', 40_000, 39_000),
      bid('c', 30_000, 28_000),
      bid('d', 6_000, 5_000),
    ]);
    const byId = Object.fromEntries(result.outcomes.map((o) => [o.bidId, o]));
    expect(byId.c?.status).toBe('lost');
    expect(byId.c?.lossReason).toBe('exceeds_remaining_budget');
    expect(byId.d?.status).toBe('won');
    expect(result.spentMinor).toBe(46_000 + 46_000 + 6_900);
  });

  it('never selects a bid above the max CPM or the per-creator cap', () => {
    const result = selectWinners(terms, [
      bid('too-expensive', 30_000, 10_000),
      bid('too-big', 45_000, 400_000),
      bid('fine', 20_000, 30_000),
    ]);
    const byId = Object.fromEntries(result.outcomes.map((o) => [o.bidId, o]));
    expect(byId['too-expensive']?.lossReason).toBe('above_max_cpm');
    expect(byId['too-big']?.lossReason).toBe('above_creator_cap');
    expect(byId.fine?.status).toBe('won');
  });

  it('breaks a tie by the earlier bid, then by id', () => {
    const result = selectWinners(terms, [
      bid('late', 20_000, 30_000, { placedAt: '2026-11-27T12:00:00.000Z' }),
      bid('early-b', 20_000, 30_000, { placedAt: '2026-11-27T09:00:00.000Z' }),
      bid('early-a', 20_000, 30_000, { placedAt: '2026-11-27T09:00:00.000Z' }),
    ]);
    expect(result.outcomes.map((o) => o.bidId)).toEqual(['early-a', 'early-b', 'late']);
  });

  it('gives the same result whatever order the bids arrive in', () => {
    const bids = [bid('a', 30_000, 30_000), bid('b', 20_000, 30_000), bid('c', 25_000, 29_000), bid('d', 9_000, 7_000)];
    const forward = selectWinners(terms, bids);
    const backward = selectWinners(terms, [...bids].reverse());
    expect(backward).toEqual(forward);
  });

  it('keeps its promises for random bids', () => {
    let seed = 42;
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;

    for (let round = 0; round < 300; round += 1) {
      const roundTerms = {
        budgetMinor: 10_000 + Math.floor(random() * 2_000_000),
        minCreators: 1 + Math.floor(random() * 8),
        targetCpmMinor: 1500,
        maxCpmMinor: 1500 + Math.floor(random() * 1500),
        feeBps: Math.floor(random() * 2500),
      };
      const bids = Array.from({ length: Math.floor(random() * 25) }, (_, i) =>
        bid(`b${i}`, 50 + Math.floor(random() * 300_000), Math.floor(random() * 400_000), {
          qualityFactor: 0.8 + Math.round(random() * 40) / 100,
        }),
      );
      const result = selectWinners(roundTerms, bids);
      const winners = result.outcomes.filter((o) => o.status === 'won');

      expect(result.spentMinor).toBeLessThanOrEqual(roundTerms.budgetMinor);
      expect(result.spentMinor + result.refundMinor).toBe(roundTerms.budgetMinor);
      expect(result.payoutMinor + result.feeMinor).toBe(result.spentMinor);
      expect(result.outcomes).toHaveLength(bids.length);
      for (const winner of winners) {
        expect(winner.costMinor).toBeLessThanOrEqual(perCreatorCapMinor(roundTerms));
        expect(winner.adjustedCpm).toBeLessThanOrEqual(roundTerms.maxCpmMinor);
      }
      // No acceptable loser would still have fitted in what was left when it was its turn.
      let remaining = roundTerms.budgetMinor;
      for (const outcome of result.outcomes) {
        if (outcome.status === 'won') remaining -= outcome.costMinor;
        else if (outcome.lossReason === 'exceeds_remaining_budget') expect(outcome.costMinor).toBeGreaterThan(remaining);
      }
    }
  });
});
