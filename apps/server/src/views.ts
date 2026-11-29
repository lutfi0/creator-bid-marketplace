import { effectiveCpmMinor, deliveryStage, evaluateBid, perCreatorCapMinor, type BidEvaluation, type ClosingResult, type Match } from '@bidbrief/domain';
import { toTerms, type BidRow, type CampaignRow, type CreatorRow } from '@bidbrief/infra';

/**
 * What each side is allowed to see.
 *
 * A creator sees a campaign through `creatorCampaignView` and nothing else. That function lists
 * its fields one by one on purpose: the advertiser's budget, spend and the other bids are not in
 * it, so they cannot leak by accident when a column is added later. There is a test for this.
 */

/** Days a winning creator has to post the video and submit its link. */
export const DELIVERY_DAYS = 7;

export function advertiserView(row: {
  id: string;
  name: string;
  country: string;
  logo_url: string | null;
  about: string | null;
  created_at: Date;
}) {
  return { id: row.id, name: row.name, country: row.country, logoUrl: row.logo_url, about: row.about, createdAt: row.created_at };
}

/** A brand as a creator may see it: who they are and how active they are. No budgets, no spend. */
export function brandView(
  row: Parameters<typeof advertiserView>[0],
  stats: { campaigns_run: number; campaigns_open: number; creators_paid: number; videos_delivered: number },
) {
  return {
    ...advertiserView(row),
    campaignsRun: stats.campaigns_run,
    campaignsOpen: stats.campaigns_open,
    creatorsPaid: stats.creators_paid,
    videosDelivered: stats.videos_delivered,
  };
}

export function creatorView(row: CreatorRow) {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    platform: row.platform,
    genres: row.genres,
    followers: row.followers,
    engagementRate: row.engagement_rate,
    avgViews: row.avg_views,
    audienceCountry: row.audience_country,
    audienceShare: row.audience_share,
    displayCurrency: row.display_currency,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    createdAt: row.created_at,
    /** 'measured' when views and engagement come from the creator's posts, with how many and when. */
    figuresSource: row.figures_source,
    figuresMeasuredAt: row.figures_measured_at,
    figuresPostCount: row.figures_post_count,
    /** Audience quality from 0 to 100 at the last measurement. Null until there is one. */
    qualityScore: row.quality_score,
  };
}

function evaluationView(evaluation: BidEvaluation) {
  return {
    feeMinor: evaluation.feeMinor,
    costMinor: evaluation.costMinor,
    cpmMinor: evaluation.cpmMinor,
    adjustedCpm: Math.round(evaluation.adjustedCpm * 100) / 100,
    verdict: evaluation.verdict,
  };
}

/** A creator's own bid. Never contains anything about other bids except how many there were. */
export function ownBidView(bid: BidRow, campaign: CampaignRow, decidedBids: number | null) {
  const evaluation = evaluateBid(toTerms(campaign), { expectedViews: bid.expected_views, qualityFactor: bid.quality_factor }, bid.amount_minor);
  return {
    id: bid.id,
    amountMinor: bid.amount_minor,
    status: bid.status,
    placedAt: bid.placed_at,
    decidedAt: bid.decided_at,
    expectedViews: bid.expected_views,
    qualityFactor: bid.quality_factor,
    adjustedCpm: Math.round(evaluation.adjustedCpm * 100) / 100,
    verdict: evaluation.verdict,
    rank: bid.rank,
    lossReason: bid.loss_reason,
    decidedBids,
    /** A winner has this long to post and send the link. */
    deliverBy: bid.status === 'won' && campaign.closed_at ? new Date(campaign.closed_at.getTime() + DELIVERY_DAYS * 86_400_000) : null,
    delivery: bid.delivered_at ? { url: bid.delivery_url, deliveredAt: bid.delivered_at } : null,
    ...deliveryProgress(bid),
  };
}

/** Where the delivery of an accepted offer stands. Null on an offer that was not accepted. */
function deliveryProgress(bid: BidRow) {
  const accepted = bid.status === 'won';
  return {
    deliveryStage: accepted ? deliveryStage(bid.delivery_stage) : null,
    deliveryVersion: bid.delivery_version ?? 0,
    revisionUsed: bid.revision_used ?? false,
    /** Held until the approved video is posted and its link is in, then released. */
    payout: accepted ? (bid.payout_released_at ? ('released' as const) : ('held' as const)) : null,
    deliveryUpdatedAt: bid.delivery_updated_at ?? null,
  };
}

export function creatorCampaignView(
  campaign: CampaignRow & { advertiser_name: string },
  match: Match,
  ownBid: BidRow | null,
  decidedBids: number | null = null,
) {
  return {
    id: campaign.id,
    advertiserId: campaign.advertiser_id,
    advertiserName: campaign.advertiser_name,
    /** True for the private campaign behind a direct offer: there was no bidding, only this creator. */
    direct: campaign.visibility === 'private',
    title: campaign.title,
    brief: campaign.brief,
    type: campaign.type,
    platform: campaign.platform,
    market: campaign.market,
    genres: campaign.genres,
    currency: campaign.currency,
    targetCpmMinor: campaign.target_cpm_minor,
    feeBps: campaign.fee_bps,
    // Not the minimum number of creators: the limit per creator is the budget divided by it, and a
    // creator who is held to that limit sees it. With both, the budget would be a multiplication.
    biddingDeadline: campaign.bidding_deadline,
    status: campaign.status,
    closedAt: campaign.closed_at,
    createdAt: campaign.created_at,
    match: { score: match.score, lines: match.lines, genreFit: match.genreFit, eligible: match.eligible, failed: match.failed },
    quote: {
      expectedViews: match.quote.expectedViews,
      qualityFactor: match.quote.qualityFactor,
      tierMedianEngagement: match.quote.tierMedianEngagement,
      suggestedMinor: match.quote.suggestedMinor,
      rangeLowMinor: match.quote.rangeLowMinor,
      rangeHighMinor: match.quote.rangeHighMinor,
      ceilingMinor: match.quote.ceilingMinor,
      ceilingReason: match.quote.ceilingReason,
    },
    ownBid: ownBid ? ownBidView(ownBid, campaign, decidedBids) : null,
  };
}

/** The advertiser's view of their own campaign: everything. */
export function advertiserCampaignView(campaign: CampaignRow) {
  return {
    id: campaign.id,
    advertiserId: campaign.advertiser_id,
    /** 'private' for the campaign behind a direct offer. */
    visibility: campaign.visibility ?? 'public',
    title: campaign.title,
    brief: campaign.brief,
    type: campaign.type,
    platform: campaign.platform,
    market: campaign.market,
    genres: campaign.genres,
    minFollowers: campaign.min_followers,
    minEngagementRate: campaign.min_engagement_rate,
    currency: campaign.currency,
    budgetMinor: campaign.budget_minor,
    targetCpmMinor: campaign.target_cpm_minor,
    maxCpmMinor: campaign.max_cpm_minor,
    minCreators: campaign.min_creators,
    creatorCapMinor: perCreatorCapMinor(toTerms(campaign)),
    feeBps: campaign.fee_bps,
    biddingDeadline: campaign.bidding_deadline,
    status: campaign.status,
    closedAt: campaign.closed_at,
    createdAt: campaign.created_at,
  };
}

export function summaryView(
  result: Pick<
    ClosingResult,
    'winners' | 'spentMinor' | 'payoutMinor' | 'feeMinor' | 'refundMinor' | 'expectedViews' | 'blendedCpmMinor' | 'belowMinCreators'
  > & { effectiveCpmMinor?: number | null },
  bids: number,
) {
  // Listed one by one: the result object also carries per-bid outcomes, which belong in the bid list.
  return {
    bids,
    winners: result.winners,
    spentMinor: result.spentMinor,
    payoutMinor: result.payoutMinor,
    feeMinor: result.feeMinor,
    refundMinor: result.refundMinor,
    expectedViews: result.expectedViews,
    blendedCpmMinor: result.blendedCpmMinor,
    /** Only where the winning bids are at hand: the preview, a projection and one campaign's page. */
    effectiveCpmMinor: result.effectiveCpmMinor ?? null,
    belowMinCreators: result.belowMinCreators,
  };
}

/** The stored result of a closed campaign, in the same shape as a live projection. */
export function closedSummary(campaign: CampaignRow, bids: number, rows: readonly BidRow[] = []) {
  const expectedViews = campaign.expected_views ?? 0;
  const spentMinor = campaign.spent_minor ?? 0;
  return summaryView(
    {
      winners: campaign.winners ?? 0,
      spentMinor,
      payoutMinor: campaign.payout_minor ?? 0,
      feeMinor: campaign.fee_minor ?? 0,
      refundMinor: campaign.refund_minor ?? 0,
      expectedViews,
      blendedCpmMinor: expectedViews > 0 ? Math.round((spentMinor * 1000) / expectedViews) : null,
      effectiveCpmMinor: effectiveCpmMinor(
        spentMinor,
        rows.filter((bid) => bid.status === 'won').map((bid) => ({ expectedViews: bid.expected_views, qualityFactor: bid.quality_factor })),
      ),
      belowMinCreators: (campaign.winners ?? 0) < campaign.min_creators,
    },
    bids,
  );
}

export function advertiserBidView(
  bid: BidRow & Pick<CreatorRow, 'handle' | 'display_name' | 'followers' | 'engagement_rate' | 'genres' | 'quality_score' | 'figures_source' | 'audience_share'>,
  campaign: CampaignRow,
  outcome: { status: 'won' | 'lost'; rank: number; lossReason: string | null } | null,
) {
  const evaluation = evaluateBid(toTerms(campaign), { expectedViews: bid.expected_views, qualityFactor: bid.quality_factor }, bid.amount_minor);
  return {
    id: bid.id,
    creator: {
      id: bid.creator_id,
      handle: bid.handle,
      displayName: bid.display_name,
      followers: bid.followers,
      engagementRate: bid.engagement_rate,
      genres: bid.genres,
      audienceShare: bid.audience_share,
      /** The audience quality score as it is today, or null while the figures are the creator's own word. */
      qualityScore: bid.figures_source === 'measured' ? (bid.quality_score ?? null) : null,
      selfReported: bid.figures_source !== 'measured',
    },
    amountMinor: bid.amount_minor,
    expectedViews: bid.expected_views,
    qualityFactor: bid.quality_factor,
    matchScore: bid.match_score,
    placedAt: bid.placed_at,
    ...evaluationView(evaluation),
    /** `pending` while bidding is open. `outcome` then says what would happen if it closed now. */
    status: bid.status,
    outcome,
    delivery: bid.delivered_at ? { url: bid.delivery_url, deliveredAt: bid.delivered_at } : null,
    ...deliveryProgress(bid),
  };
}

interface OutboxPosting {
  amount: number;
  source: string;
  destination: string;
}

/** Ledger movements of a campaign, grouped into the few lines a person wants to read. */
export function moneyMovementView(row: {
  kind: 'reserve' | 'settle';
  status: 'pending' | 'posted';
  payload: { postings: OutboxPosting[] };
  created_at: Date;
  posted_at: Date | null;
  ledger_tx_id: number | null;
  last_error: string | null;
}) {
  const sum = (match: (posting: OutboxPosting) => boolean): number =>
    row.payload.postings.filter(match).reduce((total, posting) => total + posting.amount, 0);
  const lines =
    row.kind === 'reserve'
      ? [{ label: 'budget_reserved', amountMinor: sum(() => true), count: null as number | null }]
      : [
          {
            label: 'paid_to_creators',
            amountMinor: sum((p) => p.destination.startsWith('creators:')),
            count: row.payload.postings.filter((p) => p.destination.startsWith('creators:')).length,
          },
          { label: 'platform_fee', amountMinor: sum((p) => p.destination.startsWith('platform:')), count: null },
          { label: 'returned_to_advertiser', amountMinor: sum((p) => p.destination.startsWith('advertisers:')), count: null },
        ];
  return {
    kind: row.kind,
    status: row.status,
    createdAt: row.created_at,
    postedAt: row.posted_at,
    ledgerTransactionId: row.ledger_tx_id,
    lastError: row.status === 'pending' ? row.last_error : null,
    lines,
  };
}
