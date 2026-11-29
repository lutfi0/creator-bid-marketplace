import type { DeliveryEventKind } from '@bidbrief/domain';
import type { Client, Pool } from './db';
import { withTransaction } from './db';
import { publish } from './events';
import { account, asset, type LedgerTransaction } from './ledger';

/**
 * The writes of a delivery that more than one program makes: the server when a person acts, the
 * worker when a review has waited too long, and the demo seed when it invents history. They live
 * here so all three change the same columns and write the same log lines.
 */

export type DeliveryActor = 'creator' | 'brand' | 'system';

/** One line in the log both sides read. `at` is only given by the seed, to place history in the past. */
export async function recordDeliveryEvent(
  client: Client,
  bidId: string,
  actor: DeliveryActor,
  kind: DeliveryEventKind,
  details: { note?: string | null; version?: number | null; at?: Date } = {},
): Promise<void> {
  await client.query(
    `INSERT INTO delivery_events (bid_id, actor, kind, note, version, created_at)
     VALUES ($1, $2, $3, $4, $5, coalesce($6::timestamptz, now()))`,
    [bidId, actor, kind, details.note?.trim() || null, details.version ?? null, details.at ?? null],
  );
}

/**
 * Marks a video in review as approved. Returns false when it was not in review, so two approvals
 * at once (a person and the job, or two clicks) end with one.
 */
export async function approveDelivery(
  client: Client,
  bidId: string,
  by: 'brand' | 'system',
  details: { note?: string | null; at?: Date } = {},
): Promise<boolean> {
  const { rows } = await client.query<{ delivery_version: number }>(
    `UPDATE bids
        SET delivery_stage = 'approved', approved_at = coalesce($2::timestamptz, now()),
            delivery_updated_at = coalesce($2::timestamptz, now())
      WHERE id = $1 AND status = 'won' AND delivery_stage = 'in_review'
      RETURNING delivery_version`,
    [bidId, details.at ?? null],
  );
  const row = rows[0];
  if (!row) return false;
  await recordDeliveryEvent(client, bidId, by, by === 'system' ? 'auto_approved' : 'approved', {
    note: details.note,
    version: row.delivery_version,
    at: details.at,
  });
  return true;
}

/** The amount owed to a creator since the close leaves "payable" and is recorded as paid. */
export function payoutTransaction(payout: {
  bidId: string;
  campaignId: string;
  creatorId: string;
  currency: string;
  amountMinor: number;
}): LedgerTransaction {
  return {
    reference: `bid:${payout.bidId}:payout`,
    metadata: { kind: 'payout', campaignId: payout.campaignId, creatorId: payout.creatorId, bidId: payout.bidId },
    postings: [
      {
        amount: payout.amountMinor,
        asset: asset(payout.currency),
        source: account('creators', payout.creatorId, 'payable'),
        destination: account('creators', payout.creatorId, 'paid'),
      },
    ],
  };
}

/**
 * Completes an approved delivery with the link to the posted video and releases the payout.
 *
 * The link, the stage, the release and the instruction for the ledger are written together. The
 * ledger row is unique per offer, so a payout cannot be queued twice whatever calls this.
 * Returns false when the delivery was not approved.
 */
export async function completeDelivery(
  client: Client,
  bid: { id: string; campaign_id: string; creator_id: string; amount_minor: number },
  currency: string,
  url: string,
  at?: Date,
): Promise<boolean> {
  const when = at ?? null;
  const { rowCount } = await client.query(
    `UPDATE bids
        SET delivery_url = $2, delivered_at = coalesce($3::timestamptz, now()), delivery_stage = 'completed',
            payout_released_at = coalesce($3::timestamptz, now()), delivery_updated_at = coalesce($3::timestamptz, now())
      WHERE id = $1 AND status = 'won' AND delivery_stage = 'approved'`,
    [bid.id, url, when],
  );
  if (rowCount !== 1) return false;

  await recordDeliveryEvent(client, bid.id, 'creator', 'link_submitted', { at });
  await recordDeliveryEvent(client, bid.id, 'system', 'payout_released', { at });
  await client.query(
    `INSERT INTO ledger_outbox (campaign_id, bid_id, kind, payload, created_at)
     VALUES ($1, $2, 'payout', $3, coalesce($4::timestamptz, now()))
     ON CONFLICT DO NOTHING`,
    [
      bid.campaign_id,
      bid.id,
      JSON.stringify(
        payoutTransaction({ bidId: bid.id, campaignId: bid.campaign_id, creatorId: bid.creator_id, currency, amountMinor: bid.amount_minor }),
      ),
      when,
    ],
  );
  return true;
}

export interface AutoApproved {
  bidId: string;
  campaignId: string;
}

/**
 * Approves every video that has waited longer than `afterSeconds` for the brand's review.
 *
 * Without this a brand that goes quiet would hold a creator's payout for ever. Each approval is
 * its own transaction and the row is locked with SKIP LOCKED, so two runs at once, or a run and a
 * person, approve each video once.
 */
export async function autoApproveOverdue(pool: Pool, afterSeconds: number, limit = 200): Promise<AutoApproved[]> {
  const approved: AutoApproved[] = [];
  for (let i = 0; i < limit; i += 1) {
    const one = await withTransaction(pool, async (client) => {
      const { rows } = await client.query<{ id: string; campaign_id: string }>(
        `SELECT id, campaign_id FROM bids
          WHERE delivery_stage = 'in_review' AND last_upload_at <= now() - make_interval(secs => $1)
          ORDER BY last_upload_at, id
          LIMIT 1
            FOR UPDATE SKIP LOCKED`,
        [afterSeconds],
      );
      const row = rows[0];
      if (!row) return null;
      await approveDelivery(client, row.id, 'system');
      await publish(client, { type: 'delivery.changed', campaignId: row.campaign_id });
      return { bidId: row.id, campaignId: row.campaign_id };
    });
    if (!one) break;
    approved.push(one);
  }
  return approved;
}

/** How long a brand has to review an upload before it is approved for it. Five days unless set. */
export function autoApproveSeconds(env: NodeJS.ProcessEnv = process.env): number {
  const days = Number(env.REVIEW_AUTO_APPROVE_DAYS ?? 5);
  return Math.round((Number.isFinite(days) && days > 0 ? days : 5) * 86_400);
}
