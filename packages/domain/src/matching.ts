import { OVERSIZE_FACTOR, QUALITY_MAX, QUALITY_MIN } from './benchmarks';
import { perCreatorCapMinor, quote, type Quote } from './pricing';
import type { CampaignTerms, CreatorProfile } from './types';

/**
 * Matching has two steps.
 *
 * 1. Requirements: hard rules the advertiser set. A creator who fails one never sees the campaign.
 * 2. Score: 0 to 100, built from four parts that each answer one question an advertiser would ask.
 *    Every part is returned with its points, so the ranking can be explained line by line.
 */

export type Requirement =
  | 'platform'
  | 'market'
  | 'genre'
  | 'min_followers'
  | 'min_engagement'
  | 'no_views'
  | 'ceiling_too_low'
  | 'too_large';

export const SCORE_WEIGHTS = { audience: 35, genre: 25, engagement: 25, scale: 15 } as const;
export type ScorePart = keyof typeof SCORE_WEIGHTS;

export interface ScoreLine {
  part: ScorePart;
  points: number;
  max: number;
}

export interface Match {
  eligible: boolean;
  /** Requirements the creator does not meet. Empty when eligible. */
  failed: Requirement[];
  score: number;
  lines: ScoreLine[];
  /** How the creator's genres relate to the campaign's. */
  genreFit: 'primary' | 'secondary' | 'open' | 'none';
  quote: Quote;
}

export function match(terms: CampaignTerms, creator: CreatorProfile): Match {
  const q = quote(terms, creator);
  const genreFit = fitGenre(terms, creator);

  const failed: Requirement[] = [];
  if (creator.platform !== terms.platform) failed.push('platform');
  if (creator.audienceCountry !== terms.market) failed.push('market');
  if (genreFit === 'none') failed.push('genre');
  if (creator.followers < terms.minFollowers) failed.push('min_followers');
  if (creator.engagementRate < terms.minEngagementRate) failed.push('min_engagement');
  if (q.expectedViews <= 0) failed.push('no_views');
  else if (!q.biddable) failed.push('ceiling_too_low');
  else if (fairCost(terms, q) > OVERSIZE_FACTOR * perCreatorCapMinor(terms)) failed.push('too_large');

  const lines: ScoreLine[] = [
    line('audience', clamp01(creator.audienceShare)),
    line('genre', genreFit === 'primary' || genreFit === 'open' ? 1 : genreFit === 'secondary' ? 0.6 : 0),
    line('engagement', clamp01((q.qualityFactor - QUALITY_MIN) / (QUALITY_MAX - QUALITY_MIN))),
    line('scale', scaleFit(terms, q)),
  ];

  return {
    eligible: failed.length === 0,
    failed,
    score: lines.reduce((sum, l) => sum + l.points, 0),
    lines,
    genreFit,
    quote: q,
  };
}

function fitGenre(terms: CampaignTerms, creator: CreatorProfile): Match['genreFit'] {
  if (terms.genres.length === 0) return 'open';
  const [primary, ...others] = creator.genres;
  if (primary && terms.genres.includes(primary)) return 'primary';
  if (others.some((g) => terms.genres.includes(g))) return 'secondary';
  return 'none';
}

/**
 * 1 when the creator's fair price at the target CPM fits under the per-creator cap. A creator who
 * is larger than the cap could only take part by bidding under their value, so the fit drops.
 */
function scaleFit(terms: CampaignTerms, q: Quote): number {
  const fair = fairCost(terms, q);
  if (fair <= 0) return 0;
  return clamp01(perCreatorCapMinor(terms) / fair);
}

/** What the creator would cost at exactly the target CPM, before any limit. */
function fairCost(terms: CampaignTerms, q: Quote): number {
  return (terms.targetCpmMinor * q.expectedViews * q.qualityFactor) / 1000;
}

function line(part: ScorePart, share: number): ScoreLine {
  const max = SCORE_WEIGHTS[part];
  return { part, points: Math.round(max * share), max };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
