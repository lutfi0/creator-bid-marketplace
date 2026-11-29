import { selectWinners, type ClosingResult } from '@bidbrief/domain';
import type { Client } from './db';
import { enqueue, settleTransaction } from './outbox';
import { toTerms, type BidRow, type CampaignRow } from './rows';

/**
 * Writes the result of closing one campaign: every pending bid is decided, the campaign gets its
 * totals and the settlement is queued for the ledger.
 *
 * It must run inside a transaction that holds the campaign row and its pending bids, so that all
 * three writes happen together or not at all. The worker is the only caller while the app runs.
 * The demo seed calls it too, with `closedAt` in the past, so that invented history is produced by
 * the same rules as a real close and not by a second copy of them.
 */
export async function recordClose(
  client: Client,
  campaign: CampaignRow,
  bids: readonly BidRow[],
  closedAt?: Date,
): Promise<ClosingResult> {
  const result = selectWinners(
    toTerms(campaign),
    bids.map((bid) => ({
      id: bid.id,
      amountMinor: bid.amount_minor,
      expectedViews: bid.expected_views,
      qualityFactor: bid.quality_factor,
      placedAt: bid.placed_at.toISOString(),
    })),
  );
  // Null means "now", by the database clock.
  const at = closedAt ?? null;

  if (result.outcomes.length > 0) {
    await client.query(
      `UPDATE bids AS b
          SET status = o.status, rank = o.rank, fee_minor = o.fee_minor, cost_minor = o.cost_minor,
              loss_reason = o.loss_reason, decided_at = coalesce($7::timestamptz, now())
         FROM unnest($1::uuid[], $2::text[], $3::int[], $4::bigint[], $5::bigint[], $6::text[])
              AS o (id, status, rank, fee_minor, cost_minor, loss_reason)
        WHERE b.id = o.id`,
      [
        result.outcomes.map((o) => o.bidId),
        result.outcomes.map((o) => o.status),
        result.outcomes.map((o) => o.rank),
        result.outcomes.map((o) => o.feeMinor),
        result.outcomes.map((o) => o.costMinor),
        result.outcomes.map((o) => o.lossReason),
        at,
      ],
    );
  }

  await client.query(
    `UPDATE campaigns
        SET status = 'closed', closed_at = coalesce($8::timestamptz, now()), spent_minor = $2, payout_minor = $3,
            fee_minor = $4, refund_minor = $5, winners = $6, expected_views = $7
      WHERE id = $1`,
    [campaign.id, result.spentMinor, result.payoutMinor, result.feeMinor, result.refundMinor, result.winners, result.expectedViews, at],
  );

  const creatorByBid = new Map(bids.map((bid) => [bid.id, bid.creator_id]));
  await enqueue(
    client,
    campaign.id,
    'settle',
    settleTransaction({
      id: campaign.id,
      advertiserId: campaign.advertiser_id,
      currency: campaign.currency,
      payouts: result.outcomes
        .filter((o) => o.status === 'won')
        .map((o) => ({ creatorId: creatorByBid.get(o.bidId) as string, amountMinor: o.amountMinor })),
      feeMinor: result.feeMinor,
      refundMinor: result.refundMinor,
    }),
  );

  return result;
}
