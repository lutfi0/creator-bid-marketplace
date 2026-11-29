import { createPool, FormanceLedger, PaysimProvider } from '@bidbrief/infra';
import { pino } from 'pino';
import { runOnce } from './run';

/**
 * Usage:
 *   node dist/main.js              run once and exit (Kubernetes CronJob)
 *   node dist/main.js --every 30   run every 30 seconds until stopped (docker compose)
 *
 * The exit code of a single run is 0 on success and 1 on failure, so the scheduler sees it.
 */

const log = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { service: 'worker' } });

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    log.fatal(`Missing environment variable ${name}`);
    process.exit(1);
  }
  return value;
}

function intervalSeconds(): number | null {
  const index = process.argv.indexOf('--every');
  if (index === -1) return null;
  const seconds = Number(process.argv[index + 1]);
  if (!Number.isFinite(seconds) || seconds < 1) {
    log.fatal('--every needs a number of seconds, 1 or more');
    process.exit(1);
  }
  return seconds;
}

const pool = createPool(required('DATABASE_URL'), 4);
const ledger = new FormanceLedger(required('LEDGER_URL'), process.env.LEDGER_NAME ?? 'bidbrief');
// The payment provider, for refunds of unused budget. The same settings as the server.
const payments = process.env.PAYSIM_URL
  ? new PaysimProvider(process.env.PAYSIM_URL, process.env.PAYSIM_API_KEY ?? 'sk_test_bidbrief', process.env.PAYMENT_WEBHOOK_SECRET ?? 'whsec_local_only')
  : null;
const every = intervalSeconds();

if (every === null) {
  try {
    const summary = await runOnce(pool, ledger, log, payments);
    log.info(summary, 'run finished');
  } catch {
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
} else {
  let stopping = false;
  let wake: (() => void) | null = null;
  const stop = (): void => {
    stopping = true;
    wake?.();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  log.info({ everySeconds: every }, 'worker started in interval mode');
  while (!stopping) {
    // A failed run is logged and recorded in job_runs. The loop keeps going.
    await runOnce(pool, ledger, log, payments).catch(() => undefined);
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, every * 1000);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
  await pool.end();
  log.info('worker stopped');
}
