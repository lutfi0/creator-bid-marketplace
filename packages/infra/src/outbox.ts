import type { Client, Pool } from './db';
import { account, asset, type Ledger, type LedgerTransaction } from './ledger';

/**
 * The marketplace database and the ledger are two systems, so one transaction cannot cover both.
 *
 * Instead, the money movement is written to `ledger_outbox` in the same database transaction as
 * the decision it belongs to. Sending it to the ledger happens afterwards and can be repeated:
 * the row id is the idempotency key. A crash between the two steps loses nothing, the next run
 * picks the row up.
 */

export type OutboxKind = 'reserve' | 'settle' | 'payout';

/** Budget moves into the campaign's account. The advertiser's payment itself is simulated. */
export function reserveTransaction(campaign: {
  id: string;
  advertiserId: string;
  currency: string;
  budgetMinor: number;
}): LedgerTransaction {
  return {
    reference: `campaign:${campaign.id}:reserve`,
    metadata: { kind: 'reserve', campaignId: campaign.id, advertiserId: campaign.advertiserId },
    postings: [
      {
        amount: campaign.budgetMinor,
        asset: asset(campaign.currency),
        source: 'world',
        destination: account('campaigns', campaign.id, 'budget'),
      },
    ],
  };
}

/** One atomic ledger transaction: winners are paid, the fee is taken, the rest goes back. */
export function settleTransaction(campaign: {
  id: string;
  advertiserId: string;
  currency: string;
  payouts: { creatorId: string; amountMinor: number }[];
  feeMinor: number;
  refundMinor: number;
}): LedgerTransaction {
  const budget = account('campaigns', campaign.id, 'budget');
  const unit = asset(campaign.currency);
  const postings = campaign.payouts.map((payout) => ({
    amount: payout.amountMinor,
    asset: unit,
    source: budget,
    destination: account('creators', payout.creatorId, 'payable'),
  }));
  if (campaign.feeMinor > 0) {
    postings.push({ amount: campaign.feeMinor, asset: unit, source: budget, destination: account('platform', 'fees') });
  }
  if (campaign.refundMinor > 0) {
    postings.push({
      amount: campaign.refundMinor,
      asset: unit,
      source: budget,
      destination: account('advertisers', campaign.advertiserId, 'refunds'),
    });
  }
  return {
    reference: `campaign:${campaign.id}:settle`,
    metadata: { kind: 'settle', campaignId: campaign.id, winners: String(campaign.payouts.length) },
    postings,
  };
}

export async function enqueue(
  client: Client,
  campaignId: string,
  kind: OutboxKind,
  transaction: LedgerTransaction,
): Promise<void> {
  await client.query('INSERT INTO ledger_outbox (campaign_id, kind, payload) VALUES ($1, $2, $3)', [
    campaignId,
    kind,
    JSON.stringify(transaction),
  ]);
}

interface OutboxRow {
  id: string;
  campaign_id: string;
  kind: OutboxKind;
  payload: LedgerTransaction;
}

export interface DispatchResult {
  posted: number;
  failed: number;
  campaignIds: string[];
}

/**
 * Sends pending rows to the ledger, oldest first, one transaction per row.
 *
 * `FOR UPDATE SKIP LOCKED` lets two dispatchers run side by side without sending the same row.
 * Rows are sent in creation order per campaign, so a settle is never tried before its reserve.
 */
export async function dispatchOutbox(pool: Pool, ledger: Ledger, limit = 50): Promise<DispatchResult> {
  const result: DispatchResult = { posted: 0, failed: 0, campaignIds: [] };
  const blocked = new Set<string>();

  for (let i = 0; i < limit; i += 1) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<OutboxRow>(
        `SELECT id, campaign_id, kind, payload
           FROM ledger_outbox
          WHERE status = 'pending' AND NOT (campaign_id = ANY($1::uuid[]))
          ORDER BY created_at, id
          LIMIT 1
            FOR UPDATE SKIP LOCKED`,
        [[...blocked]],
      );
      const row = rows[0];
      if (!row) {
        await client.query('COMMIT');
        break;
      }

      const outcome = await ledger.post(row.id, row.payload);
      if (outcome.ok) {
        await client.query(
          `UPDATE ledger_outbox
              SET status = 'posted', posted_at = now(), ledger_tx_id = $2, attempts = attempts + 1, last_error = NULL
            WHERE id = $1`,
          [row.id, outcome.transactionId],
        );
        result.posted += 1;
        result.campaignIds.push(row.campaign_id);
      } else {
        await client.query('UPDATE ledger_outbox SET attempts = attempts + 1, last_error = $2 WHERE id = $1', [
          row.id,
          outcome.error,
        ]);
        result.failed += 1;
        blocked.add(row.campaign_id);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  return result;
}
