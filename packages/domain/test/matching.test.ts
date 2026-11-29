import { describe, expect, it } from 'vitest';
import { match, SCORE_WEIGHTS, type CampaignTerms, type CreatorProfile } from '../src';

const terms: CampaignTerms = {
  platform: 'tiktok',
  market: 'DE',
  genres: ['beauty', 'fashion'],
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

describe('requirements', () => {
  it('passes a creator who meets all of them', () => {
    const m = match(terms, creator);
    expect(m.eligible).toBe(true);
    expect(m.failed).toEqual([]);
  });

  it.each([
    ['platform', { platform: 'instagram' }],
    ['market', { audienceCountry: 'US' }],
    ['genre', { genres: ['gaming'] }],
    ['min_followers', { followers: 9_999 }],
    ['min_engagement', { engagementRate: 0.029 }],
    ['no_views', { avgViews: 0 }],
  ] as const)('fails on %s', (requirement, change) => {
    const m = match(terms, { ...creator, ...change } as CreatorProfile);
    expect(m.eligible).toBe(false);
    expect(m.failed).toContain(requirement);
  });

  it('treats a campaign without genres as open to everyone', () => {
    const m = match({ ...terms, genres: [] }, { ...creator, genres: ['gaming'] });
    expect(m.eligible).toBe(true);
    expect(m.genreFit).toBe('open');
  });
});

describe('score', () => {
  it('is the sum of its lines and never above 100', () => {
    const m = match(terms, creator);
    expect(m.score).toBe(m.lines.reduce((s, l) => s + l.points, 0));
    expect(m.score).toBeLessThanOrEqual(100);
    for (const l of m.lines) expect(l.points).toBeLessThanOrEqual(SCORE_WEIGHTS[l.part]);
  });

  it('ranks a primary genre match above a secondary one', () => {
    const primary = match(terms, creator);
    const secondary = match(terms, { ...creator, genres: ['lifestyle', 'fashion'] });
    expect(secondary.genreFit).toBe('secondary');
    expect(primary.score).toBeGreaterThan(secondary.score);
  });

  it('rewards a larger share of the audience in the market', () => {
    expect(match(terms, { ...creator, audienceShare: 0.9 }).score).toBeGreaterThan(match(terms, creator).score);
  });

  it('lowers the scale fit of a creator who is larger than the per-creator cap', () => {
    // Fair cost 3,375 against a cap of 2,400: larger than the cap, but not by twice.
    const big = match(terms, { ...creator, followers: 600_000, avgViews: 300_000 });
    expect(big.eligible).toBe(true);
    const scale = big.lines.find((l) => l.part === 'scale');
    expect(scale?.points).toBeLessThan(SCORE_WEIGHTS.scale);
  });

  it('does not match a creator whose fair price is more than twice the per-creator cap', () => {
    const huge = match(terms, { ...creator, followers: 2_000_000, avgViews: 900_000, engagementRate: 0.076 });
    expect(huge.eligible).toBe(false);
    expect(huge.failed).toEqual(['too_large']);
  });
});
