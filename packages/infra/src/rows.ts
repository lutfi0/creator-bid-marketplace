import type { CampaignTerms, CampaignType, CreatorProfile, Currency, Genre, Market, Platform } from '@bidbrief/domain';

/** Database rows as they come back from `pg`, and their mapping to domain objects. */

export interface CampaignRow {
  id: string;
  advertiser_id: string;
  title: string;
  brief: string;
  type: CampaignType;
  platform: Platform;
  market: Market;
  genres: Genre[];
  min_followers: number;
  min_engagement_rate: number;
  currency: Currency;
  budget_minor: number;
  target_cpm_minor: number;
  max_cpm_minor: number;
  min_creators: number;
  fee_bps: number;
  bidding_deadline: Date;
  /** 'unpaid' until the brand's payment has arrived. Creators never see an unpaid campaign. */
  status: 'unpaid' | 'open' | 'closed';
  closed_at: Date | null;
  spent_minor: number | null;
  payout_minor: number | null;
  fee_minor: number | null;
  refund_minor: number | null;
  winners: number | null;
  expected_views: number | null;
  created_at: Date;
  /** 'private' for the campaign behind a direct offer: never listed, readable by its two parties only. */
  visibility?: 'public' | 'private';
}

export interface CreatorRow {
  id: string;
  handle: string;
  display_name: string;
  platform: Platform;
  genres: Genre[];
  followers: number;
  engagement_rate: number;
  avg_views: number;
  audience_country: Market;
  audience_share: number;
  display_currency: Currency;
  avatar_url: string | null;
  bio: string | null;
  created_at: Date;
  /** Whether views and engagement are measured from posts or the creator's own word. */
  figures_source: 'self_reported' | 'measured';
  figures_measured_at: Date | null;
  figures_post_count: number;
  quality_score: number | null;
  /** The person this profile belongs to, when profiles have been linked. */
  identity_id: string | null;
  /** pgvector's text format; null until the vector has been built. */
  concept_vector: string | null;
}

export interface BidRow {
  id: string;
  campaign_id: string;
  creator_id: string;
  amount_minor: number;
  expected_views: number;
  quality_factor: number;
  match_score: number;
  status: 'pending' | 'won' | 'lost' | 'withdrawn';
  rank: number | null;
  fee_minor: number | null;
  cost_minor: number | null;
  loss_reason: string | null;
  decided_at: Date | null;
  placed_at: Date;
  created_at: Date;
  delivery_url: string | null;
  delivered_at: Date | null;
  /** Null on an accepted offer means nothing has been uploaded yet. */
  delivery_stage: 'in_review' | 'revision_requested' | 'approved' | 'completed' | null;
  delivery_version: number;
  revision_used: boolean;
  last_upload_at: Date | null;
  approved_at: Date | null;
  payout_released_at: Date | null;
  delivery_updated_at: Date | null;
}

export function toTerms(row: CampaignRow): CampaignTerms {
  return {
    platform: row.platform,
    market: row.market,
    genres: row.genres,
    minFollowers: row.min_followers,
    minEngagementRate: row.min_engagement_rate,
    currency: row.currency,
    budgetMinor: row.budget_minor,
    targetCpmMinor: row.target_cpm_minor,
    maxCpmMinor: row.max_cpm_minor,
    minCreators: row.min_creators,
    feeBps: row.fee_bps,
  };
}

export function toProfile(row: CreatorRow): CreatorProfile {
  return {
    platform: row.platform,
    genres: row.genres,
    followers: row.followers,
    engagementRate: row.engagement_rate,
    avgViews: row.avg_views,
    audienceCountry: row.audience_country,
    audienceShare: row.audience_share,
    figuresSource: row.figures_source,
  };
}
