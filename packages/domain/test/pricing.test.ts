import { describe, expect, it } from 'vitest';
import {
  costMinor,
  creatorValue,
  evaluateAgainstQuote,
  evaluateBid,
  feeMinor,
  netFromCostMinor,
  perCreatorCapMinor,
  quote,
  wholeUnits,
  type CampaignTerms,
  type CreatorProfile,
} from '../src';

const terms: CampaignTerms = {
  platform: 'tiktok',
  market: 'DE',
  genres: ['beauty'],
  minFollowers: 10_000,
  minEngagementRate: 0.03,
  currency: 'EUR',
  budgetMinor: 1_200_000,
  targetCpmMinor: 1500,
  maxCpmMinor: 1800,
  minCreators: 5,
  feeBps: 1500,
};

const creator: CreatorProfile = {
  platform: 'tiktok',
  genres: ['beauty', 'lifestyle'],
  followers: 120_000,
  engagementRate: 0.074,
  avgViews: 40_000,
  audienceCountry: 'DE',
  audienceShare: 0.75,
};

describe('creatorValue', () => {
  it('counts only the views that land in the audience country', () => {
    expect(creatorValue(creator).expectedViews).toBe(30_000);
  });

  it('is 1.0 at the tier median and clamps at both ends', () => {
    expect(creatorValue(creator).qualityFactor).toBe(1);
    expect(creatorValue({ ...creator, engagementRate: 0.5 }).qualityFactor).toBe(1.2);
    expect(creatorValue({ ...creator, engagementRate: 0.001 }).qualityFactor).toBe(0.8);
  });
});

describe('fee', () => {
  it('is added on top of the bid', () => {
    expect(feeMinor(40_000, 1500)).toBe(6_000);
    expect(costMinor(40_000, 1500)).toBe(46_000);
  });

  it('netFromCost is the exact inverse: the largest bid whose cost fits', () => {
    for (const cost of [1, 99, 115, 116, 12_345, 240_000, 999_999]) {
      const net = netFromCostMinor(cost, 1500);
      expect(costMinor(net, 1500)).toBeLessThanOrEqual(cost);
      expect(costMinor(net + 1, 1500)).toBeGreaterThan(cost);
    }
  });
});

describe('quote', () => {
  it('turns the target CPM into a suggested creator price', () => {
    const q = quote(terms, creator);
    // 30,000 views at 15.00 per 1,000 = 450.00 cost, of which the creator gets 450.00 / 1.15.
    expect(costMinor(q.suggestedMinor, 1500)).toBeLessThanOrEqual(45_000);
    expect(q.suggestedMinor).toBe(netFromCostMinor(45_000, 1500));
    expect(q.rangeLowMinor).toBe(wholeUnits(q.suggestedMinor * 0.8));
    expect(q.rangeLowMinor % 100).toBe(0);
    expect(q.rangeHighMinor % 100).toBe(0);
    expect(q.ceilingReason).toBe('max_cpm');
  });

  it('never suggests more than the ceiling', () => {
    const q = quote(terms, creator);
    expect(q.suggestedMinor).toBeLessThanOrEqual(q.ceilingMinor);
    expect(q.rangeHighMinor).toBeLessThanOrEqual(q.ceilingMinor);
  });

  it('caps a large creator at budget / minCreators', () => {
    const big = { ...creator, followers: 2_000_000, avgViews: 900_000, engagementRate: 0.076 };
    const q = quote(terms, big);
    expect(q.ceilingReason).toBe('creator_cap');
    expect(costMinor(q.ceilingMinor, 1500)).toBeLessThanOrEqual(perCreatorCapMinor(terms));
    expect(q.suggestedMinor).toBe(q.ceilingMinor);
  });

  it('is not biddable when the creator has no in-market views', () => {
    expect(quote(terms, { ...creator, avgViews: 0 }).biddable).toBe(false);
  });

  it('pays more for the same views when engagement is above the tier median', () => {
    const strong = quote(terms, { ...creator, engagementRate: 0.09 });
    expect(strong.qualityFactor).toBeGreaterThan(1);
    expect(strong.suggestedMinor).toBeGreaterThan(quote(terms, creator).suggestedMinor);
  });
});

describe('evaluateBid', () => {
  const value = creatorValue(creator);

  it('accepts every bid up to the ceiling and rejects the next cent', () => {
    const q = quote(terms, creator);
    expect(evaluateBid(terms, value, q.ceilingMinor).acceptable).toBe(true);
    expect(evaluateBid(terms, value, q.ceilingMinor + 1).acceptable).toBe(false);
  });

  it('labels a bid against the target', () => {
    const q = quote(terms, creator);
    expect(evaluateBid(terms, value, q.suggestedMinor).verdict).toBe('at_or_below_target');
    expect(evaluateBid(terms, value, q.ceilingMinor).verdict).toBe('above_target');
    expect(evaluateBid(terms, value, q.ceilingMinor + 1).verdict).toBe('above_max_cpm');
    expect(evaluateBid(terms, value, 50).verdict).toBe('below_minimum');
  });

  it('agrees with the quote-only evaluation the browser uses, for every kind of creator', () => {
    const creators = [
      creator,
      { ...creator, engagementRate: 0.12 },
      { ...creator, engagementRate: 0.02, avgViews: 9_000 },
      { ...creator, followers: 2_000_000, avgViews: 900_000 },
    ];
    for (const c of creators) {
      const q = quote(terms, c);
      for (const amount of [50, 100, q.rangeLowMinor, q.suggestedMinor, q.suggestedMinor + 1, q.ceilingMinor, q.ceilingMinor + 1, q.ceilingMinor * 3]) {
        const full = evaluateBid(terms, q, amount);
        const fromQuote = evaluateAgainstQuote(q, terms, amount);
        expect(fromQuote.acceptable).toBe(full.acceptable);
        expect(fromQuote.costMinor).toBe(full.costMinor);
        expect(fromQuote.adjustedCpm).toBe(full.adjustedCpm);
        if (full.acceptable) expect(fromQuote.verdict).toBe(full.verdict);
      }
    }
  });

  it('reports the cap before the CPM for a creator the cap binds', () => {
    const bigValue = creatorValue({ ...creator, followers: 2_000_000, avgViews: 900_000 });
    expect(evaluateBid(terms, bigValue, 240_000).verdict).toBe('above_creator_cap');
  });
});
