import type { ClosingResult } from '@bidbrief/domain';
import {
  publish,
  recordClose,
  withTransaction,
  type BidRow,
  type CampaignRow,
  type Client,
  type Pool,
} from '@bidbrief/infra';

export interface ClosedCampaign {
  campaignId: string;
  bids: number;
  result: ClosingResult;
}

export interface CloseOutcome {
  closed: ClosedCampaign[];
  /** Campaigns that could not be closed. They are still open and the next run tries them again. */
  failed: { campaignId: string; error: Error }[];
}

/**
 * Closes every campaign whose bidding deadline has passed.
 *
 * Each campaign is closed in its own transaction. When one fails, its transaction is rolled back,
 * it is set aside for the rest of this run and the others are closed: one bad campaign cannot hold
 * back those after it. A failure that happens before a campaign is picked (the database is gone)
 * ends the run.
 */
export async function closeDueCampaigns(pool: Pool, limit = 100): Promise<CloseOutcome> {
  const outcome: CloseOutcome = { closed: [], failed: [] };
  for (let i = 0; i < limit; i += 1) {
    let picked: string | null = null;
    try {
      const setAside = outcome.failed.map((one) => one.campaignId);
      const one = await withTransaction(pool, (client) => closeNextDueCampaign(client, setAside, (id) => (picked = id)));
      if (!one) break;
      outcome.closed.push(one);
    } catch (error) {
      if (!picked) throw error;
      outcome.failed.push({ campaignId: picked, error: error as Error });
    }
  }
  return outcome;
}

/**
 * Why this is correct when it runs twice, or twice at the same time:
 *
 * - The campaign row is locked with FOR UPDATE. A second worker skips it (SKIP LOCKED) and, once
 *   the first has committed, no longer finds it because its status is `closed`.
 * - Placing or changing a bid takes a shared lock on the same row and checks the deadline against
 *   the database clock. So a bid is either committed before the close reads the bids, or it
 *   waits, sees a closed campaign and is refused. There is no window in between.
 * - Bids, campaign totals and the ledger instruction are written in this one transaction
 *   (`recordClose`). Either all of it happened or none of it did.
 */
async function closeNextDueCampaign(client: Client, setAside: readonly string[], onPick: (campaignId: string) => void): Promise<ClosedCampaign | null> {
  const due = await client.query<CampaignRow>(
    `SELECT *
       FROM campaigns
      WHERE status = 'open' AND bidding_deadline <= now() AND NOT (id = ANY($1::uuid[]))
      ORDER BY bidding_deadline, id
      LIMIT 1
        FOR UPDATE SKIP LOCKED`,
    [setAside],
  );
  const campaign = due.rows[0];
  if (!campaign) return null;
  onPick(campaign.id);

  const { rows: bids } = await client.query<BidRow>(
    `SELECT * FROM bids WHERE campaign_id = $1 AND status = 'pending' FOR UPDATE`,
    [campaign.id],
  );

  const result = await recordClose(client, campaign, bids);

  await publish(client, { type: 'campaign.closed', campaignId: campaign.id });
  return { campaignId: campaign.id, bids: bids.length, result };
}
