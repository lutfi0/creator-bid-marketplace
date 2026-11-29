export const PLATFORMS = ['tiktok', 'instagram'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const MARKETS = ['DE', 'FR', 'UK', 'US'] as const;
export type Market = (typeof MARKETS)[number];

export const CURRENCIES = ['EUR', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CAMPAIGN_TYPES = ['product', 'music', 'app'] as const;
export type CampaignType = (typeof CAMPAIGN_TYPES)[number];

export const GENRES = [
  'beauty',
  'comedy',
  'fashion',
  'finance',
  'fitness',
  'food',
  'gaming',
  'lifestyle',
  'music',
  'tech',
  'travel',
] as const;
export type Genre = (typeof GENRES)[number];

/** What a creator tells the marketplace about one social profile. */
export interface CreatorProfile {
  platform: Platform;
  /** Ordered: the first genre is the creator's primary one. */
  genres: Genre[];
  followers: number;
  /** Engagements divided by reach, as a fraction (0.074 = 7.4%). */
  engagementRate: number;
  /** Average views per post over the creator's recent posts. */
  avgViews: number;
  /** Country where most of the audience lives. */
  audienceCountry: Market;
  /** Share of the audience in that country, as a fraction. */
  audienceShare: number;
  /**
   * Where views and engagement come from: measured from the creator's recent posts, or typed in by
   * the creator. Left out means measured, which is what the rules assumed before the distinction.
   */
  figuresSource?: 'measured' | 'self_reported';
}

/** The commercial terms an advertiser sets on a campaign. All money in minor units of `currency`. */
export interface CampaignTerms {
  platform: Platform;
  market: Market;
  /** Empty means the campaign is open to every genre. */
  genres: Genre[];
  minFollowers: number;
  minEngagementRate: number;
  currency: Currency;
  /** Total the advertiser is willing to spend, platform fee included. */
  budgetMinor: number;
  /** The advertiser's goal: cost per 1,000 expected in-market views. */
  targetCpmMinor: number;
  /** Hard ceiling. A bid above it can never win. */
  maxCpmMinor: number;
  /** The budget is split so that no single creator can take more than budget / minCreators. */
  minCreators: number;
  /** Platform fee in basis points, added on top of the creator's bid. */
  feeBps: number;
}
