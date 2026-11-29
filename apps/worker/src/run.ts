import { autoApproveOverdue, autoApproveSeconds, dispatchOutbox, publish, runChores, type Ledger, type Pool, refundClosedCampaigns, type PaymentProvider } from '@bidbrief/infra';
import type { Logger } from 'pino';
import { closeDueCampaigns } from './close';

export const JOB_NAME = 'close-campaigns';

export interface RunSummary {
  campaignsClosed: number;
  ledgerPosted: number;
  ledgerFailed: number;
  /** Videos approved because the brand did not review them in time. */
  videosAutoApproved: number;
}

/**
 * One run of the job: close what is due, then send pending money movements to the ledger.
 *
 * The second step also picks up anything an earlier run, or the server, could not send. That is
 * what makes a ledger outage a delay and not a loss.
 */
export async function runOnce(pool: Pool, ledger: Ledger, log: Logger, payments: PaymentProvider | null = null): Promise<RunSummary> {
  const run = await pool.query<{ id: number }>('INSERT INTO job_runs (job) VALUES ($1) RETURNING id', [JOB_NAME]);
  const runId = run.rows[0]?.id;
  const summary: RunSummary = { campaignsClosed: 0, ledgerPosted: 0, ledgerFailed: 0, videosAutoApproved: 0 };
  const problems: string[] = [];

  /** One part of the run. What goes wrong in it is recorded, and the other parts still happen. */
  const step = async (name: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      problems.push(`${name}: ${(error as Error).message}`);
      log.error({ err: error, step: name }, 'a step of the job failed');
    }
  };

  await step('closing', async () => {
    const { closed, failed } = await closeDueCampaigns(pool);
    summary.campaignsClosed = closed.length;
    for (const one of closed) {
      log.info(
        {
          campaignId: one.campaignId,
          bids: one.bids,
          winners: one.result.winners,
          spentMinor: one.result.spentMinor,
          refundMinor: one.result.refundMinor,
        },
        'campaign closed',
      );
    }
    for (const one of failed) {
      problems.push(`campaign ${one.campaignId}: ${one.error.message}`);
      log.error({ err: one.error, campaignId: one.campaignId }, 'campaign could not be closed, will try again next run');
    }
  });

  // A brand that does not review an uploaded video in time does not get to hold the payout.
  await step('automatic approval', async () => {
    const approved = await autoApproveOverdue(pool, autoApproveSeconds());
    summary.videosAutoApproved = approved.length;
    for (const one of approved) log.info(one, 'video approved automatically, the review period has passed');
  });

  await step('ledger', async () => {
    // Enough for a backlog, such as the first run on fresh demo data. What is left goes out on the next run.
    const dispatched = await dispatchOutbox(pool, ledger, 200);
    summary.ledgerPosted = dispatched.posted;
    summary.ledgerFailed = dispatched.failed;
    for (const campaignId of new Set(dispatched.campaignIds)) {
      await publish(pool, { type: 'campaign.funded', campaignId });
    }
    if (dispatched.failed > 0) log.warn({ failed: dispatched.failed }, 'ledger postings failed, will retry next run');
  });

  // Budget a closed campaign did not use goes back to the brand at the payment provider.
  // One row per payment makes this happen once; a failed refund is tried again on later runs.
  await step('refunds', async () => {
    const refunds = await refundClosedCampaigns(pool, payments);
    if (refunds.refunded > 0 || refunds.failed > 0) log.info(refunds, 'unused budget refunded');
  });

  // The rest of the housekeeping: direct offers nobody answered, today's snapshot of every
  // creator's figures, and the watchlist reports that are due. Each step is safe to repeat.
  await step('housekeeping', async () => {
    const chores = await runChores(pool, { reportIntervalDays: Number(process.env.REPORT_INTERVAL_DAYS) || 7 });
    if (chores.directOffersExpired + chores.snapshotsTaken + chores.reportsWritten > 0) log.info(chores, 'housekeeping done');
  });

  // The run counts as failed when any part of it did, so the scheduler and the status page see it.
  const failure = problems.length > 0 ? new Error(problems.join('; ').slice(0, 2_000)) : null;

  await pool.query(
    'UPDATE job_runs SET finished_at = now(), campaigns_closed = $2, ledger_posted = $3, error = $4 WHERE id = $1',
    [runId, summary.campaignsClosed, summary.ledgerPosted, failure?.message ?? null],
  );
  await publish(pool, { type: 'job.finished', job: JOB_NAME }).catch(() => undefined);

  if (failure) throw failure;
  return summary;
}
