import type {
  DeliveryStage,
  BidVerdict,
  CampaignType,
  Currency,
  Genre,
  LossReason,
  Market,
  Platform,
  Requirement,
  ScoreLine,
} from '@bidbrief/domain';

/** Shapes the server returns. Dates arrive as ISO strings. */

export interface Advertiser {
  id: string;
  name: string;
  country: Market;
  /** A site path or a data URL. Null when the brand has no logo. */
  logoUrl: string | null;
  about: string | null;
  createdAt: string;
}

export type AdvertiserInput = Pick<Advertiser, 'name' | 'country'> & Partial<Pick<Advertiser, 'logoUrl' | 'about'>>;

/** A brand as a creator may see it: who they are and how active, never what they spend. */
export interface BrandProfile extends Advertiser {
  campaignsRun: number;
  campaignsOpen: number;
  creatorsPaid: number;
  videosDelivered: number;
}

export interface Creator {
  id: string;
  handle: string;
  displayName: string;
  platform: Platform;
  genres: Genre[];
  followers: number;
  engagementRate: number;
  avgViews: number;
  audienceCountry: Market;
  audienceShare: number;
  displayCurrency: Currency;
  /** A site path or a data URL. Null when the creator has no photo. */
  avatarUrl: string | null;
  bio: string | null;
  createdAt: string;
  /** 'measured' when views and engagement come from the creator's posts and not from what they typed. */
  figuresSource: 'measured' | 'self_reported';
  figuresMeasuredAt: string | null;
  figuresPostCount: number;
  /** Audience quality from 0 to 100 at the last measurement. Null until there is one. */
  qualityScore: number | null;
}

export type CreatorInput = Omit<Creator, 'id' | 'createdAt' | 'avatarUrl' | 'bio' | 'figuresSource' | 'figuresMeasuredAt' | 'figuresPostCount' | 'qualityScore'> &
  Partial<Pick<Creator, 'avatarUrl' | 'bio'>>;

export interface Identities {
  advertisers: Advertiser[];
  creators: Creator[];
}

export interface Meta {
  platforms: Platform[];
  markets: Market[];
  currencies: Currency[];
  campaignTypes: CampaignType[];
  genres: Genre[];
  feeBps: number;
  minBidMinor: number;
  suggestedRangeSpread: number;
  scoreWeights: Record<ScoreLine['part'], number>;
  usdPerEur: number;
  benchmarkCpm: { platform: Platform; market: Market; currency: Currency; cpmMinor: number }[];
  engagementMedians: { platform: Platform; tier: string; label: string; minFollowers: number; median: number }[];
}

export interface SystemStatus {
  serverTime: string;
  closingJob: { lastStartedAt: string | null; lastFinishedAt: string | null; lastError: string | null; lastClosed: number | null };
  campaignsWaitingToClose: number;
  ledgerPostingsPending: number;
}

export type BidStatus = 'pending' | 'won' | 'lost' | 'withdrawn';

export interface OwnBid {
  id: string;
  amountMinor: number;
  status: BidStatus;
  placedAt: string;
  decidedAt: string | null;
  expectedViews: number;
  qualityFactor: number;
  adjustedCpm: number;
  verdict: BidVerdict;
  rank: number | null;
  lossReason: LossReason | null;
  decidedBids: number | null;
  /** Set for a winner: the date by which the video should be posted. */
  deliverBy: string | null;
  delivery: { url: string; deliveredAt: string } | null;
  /** Where the delivery of an accepted offer stands. Null on an offer that was not accepted. */
  deliveryStage: DeliveryStage | null;
  deliveryVersion: number;
  revisionUsed: boolean;
  /** Held until the approved video is posted and its link is in, then released. */
  payout: 'held' | 'released' | null;
  deliveryUpdatedAt: string | null;
}

export interface QuoteView {
  expectedViews: number;
  qualityFactor: number;
  tierMedianEngagement: number;
  suggestedMinor: number;
  rangeLowMinor: number;
  rangeHighMinor: number;
  ceilingMinor: number;
  ceilingReason: 'max_cpm' | 'creator_cap';
}

/** A campaign as a creator sees it. There is no budget here, by design. */
export interface MatchedCampaign {
  /** A private deal agreed with this creator, not a bidding round. */
  direct?: boolean;
  id: string;
  advertiserId: string;
  advertiserName: string;
  title: string;
  brief: string;
  type: CampaignType;
  platform: Platform;
  market: Market;
  genres: Genre[];
  currency: Currency;
  targetCpmMinor: number;
  feeBps: number;
  biddingDeadline: string;
  status: 'open' | 'closed';
  closedAt: string | null;
  createdAt: string;
  match: { score: number; lines: ScoreLine[]; genreFit: 'primary' | 'secondary' | 'open' | 'none'; eligible: boolean; failed: Requirement[] };
  quote: QuoteView;
  ownBid: OwnBid | null;
}

export interface CreatorBidEntry {
  campaign: {
    id: string;
    advertiserId: string;
    advertiserName: string;
    title: string;
    type: CampaignType;
    platform: Platform;
    market: Market;
    currency: Currency;
    targetCpmMinor: number;
    biddingDeadline: string;
    status: 'open' | 'closed';
    closedAt: string | null;
  };
  score: number;
  bid: OwnBid;
}

export type CreatorActivity = {
  at: string;
  campaignId: string;
  title: string;
  advertiserId: string;
  advertiserName: string;
  currency: Currency;
} & (
  | { kind: 'won'; amountMinor: number; delivered: boolean; stage: DeliveryStage }
  | { kind: 'not_selected'; amountMinor: number; lossReason: LossReason | null }
  | { kind: 'closing_soon'; amountMinor: number; deadline: string }
  | { kind: 'new_match'; score: number; deadline: string; rangeLowMinor: number; rangeHighMinor: number }
  /** A brand made an offer to this creator alone. `campaignId` is the offer's id here. */
  | { kind: 'direct_offer'; offerId: string; amountMinor: number; deadline: string }
  | { kind: 'direct_counter_declined'; offerId: string; amountMinor: number; deadline: string }
);

export interface AdvertiserActivity {
  kind:
    | 'campaign_closed'
    | 'offers_received'
    | 'closing_soon'
    | 'video_delivered'
    | 'video_uploaded'
    /** Direct offers and reports. `campaignId` is the offer's or the report's id on these. */
    | 'direct_countered'
    | 'direct_accepted'
    | 'direct_declined'
    | 'direct_expired'
    | 'report_ready';
  at: string;
  campaignId: string;
  /** Set on the kinds that are about one creator's delivery. */
  bidId: string | null;
  title: string;
  currency: Currency;
  count: number | null;
  winners: number | null;
  spentMinor: number | null;
  handle: string | null;
  url: string | null;
  deadline: string;
}

export interface CampaignTermsInput {
  platform: Platform;
  market: Market;
  genres: Genre[];
  minFollowers: number;
  minEngagementRate: number;
  currency: Currency;
  budgetMinor: number;
  targetCpmMinor: number;
  maxCpmMinor: number;
  minCreators: number;
}

export interface CampaignInput extends CampaignTermsInput {
  title: string;
  brief: string;
  type: CampaignType;
  closesInSeconds?: number;
  biddingDeadline?: string;
}

export interface AdvertiserCampaign extends CampaignTermsInput {
  /** Private: a direct deal with one creator. */
  visibility?: 'public' | 'private';
  id: string;
  advertiserId: string;
  title: string;
  brief: string;
  type: CampaignType;
  creatorCapMinor: number;
  feeBps: number;
  biddingDeadline: string;
  /** 'unpaid' until the brand's payment has arrived. Creators never see an unpaid campaign. */
  status: 'unpaid' | 'open' | 'closed';
  closedAt: string | null;
  createdAt: string;
}

export interface Summary {
  bids: number;
  winners: number;
  spentMinor: number;
  payoutMinor: number;
  feeMinor: number;
  refundMinor: number;
  expectedViews: number;
  blendedCpmMinor: number | null;
  /** Cost per 1,000 quality-adjusted views, to hold against the target. Null in lists. */
  effectiveCpmMinor: number | null;
  belowMinCreators: boolean;
}

export interface AdvertiserCampaignListItem extends AdvertiserCampaign {
  bids: number;
  result: Summary | null;
}

export interface AdvertiserBid {
  id: string;
  creator: {
    id: string;
    handle: string;
    displayName: string;
    followers: number;
    engagementRate: number;
    genres: Genre[];
    audienceShare: number;
    /** Audience quality from 0 to 100, or null while the figures are the creator's own word. */
    qualityScore: number | null;
    selfReported: boolean;
  };
  amountMinor: number;
  expectedViews: number;
  qualityFactor: number;
  matchScore: number;
  placedAt: string;
  feeMinor: number;
  costMinor: number;
  cpmMinor: number;
  adjustedCpm: number;
  verdict: BidVerdict;
  status: BidStatus;
  outcome: { status: 'won' | 'lost'; rank: number; lossReason: LossReason | null } | null;
  delivery: { url: string; deliveredAt: string } | null;
  deliveryStage: DeliveryStage | null;
  deliveryVersion: number;
  revisionUsed: boolean;
  payout: 'held' | 'released' | null;
  deliveryUpdatedAt: string | null;
}

export interface MoneyMovement {
  kind: 'reserve' | 'settle';
  status: 'pending' | 'posted';
  createdAt: string;
  postedAt: string | null;
  ledgerTransactionId: number | null;
  lastError: string | null;
  lines: { label: 'budget_reserved' | 'paid_to_creators' | 'platform_fee' | 'returned_to_advertiser'; amountMinor: number; count: number | null }[];
}

export interface AdvertiserCampaignDetail {
  campaign: AdvertiserCampaign;
  eligibleCreators: number;
  bids: AdvertiserBid[];
  summary: Summary;
  moneyMovements: MoneyMovement[];
}

export interface Preview {
  feeBps: number;
  creatorCapMinor: number;
  creatorsOnPlatformAndMarket: number;
  eligibleCreators: number;
  cappedCreators: number;
  blockers: Partial<Record<Requirement, number>>;
  medianSuggestedMinor: number | null;
  atSuggestedPrices: Summary;
}

export type MarketEvent =
  | { type: 'campaign.created' | 'campaign.closed' | 'campaign.funded' | 'bid.changed' | 'delivery.submitted' | 'delivery.changed'; campaignId: string }
  | { type: 'job.finished'; job: string };
