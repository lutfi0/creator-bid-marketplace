import { DEFAULT_FEE_BPS } from '@bidbrief/domain';
import { createPool, FormanceLedger, PaysimProvider, subscribe } from '@bidbrief/infra';
import { pino } from 'pino';
import { buildApp } from './app';
import { configFromEnv, startupNotice } from './assistant/service';

const log = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { service: 'server' } });

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    log.fatal(`Missing environment variable ${name}`);
    process.exit(1);
  }
  return value;
}

const databaseUrl = required('DATABASE_URL');
const pool = createPool(databaseUrl);
const ledger = new FormanceLedger(required('LEDGER_URL'), process.env.LEDGER_NAME ?? 'bidbrief');
const feeBps = Number(process.env.PLATFORM_FEE_BPS ?? DEFAULT_FEE_BPS);


// DEMO_ACCESS=true adds the demo shortcuts: the "skip payment" button and the simulated IP
// country on the checkout page. It is off unless asked for.
const demoAccess = process.env.DEMO_ACCESS === 'true';

// The payment provider. PAYSIM_URL points at the simulated provider (apps/paysim). Leave it out
// to run without payments: a published campaign then opens at once.
const payments = process.env.PAYSIM_URL
  ? new PaysimProvider(process.env.PAYSIM_URL, process.env.PAYSIM_API_KEY ?? 'sk_test_bidbrief', process.env.PAYMENT_WEBHOOK_SECRET ?? 'whsec_local_only')
  : null;

const app = await buildApp(
  { pool, ledger, feeBps, demoAccess, payments, geoHeader: process.env.TRUSTED_GEO_HEADER ?? null, proxyHops: Number(process.env.TRUSTED_PROXY_HOPS ?? 0) || 0 },
  log,
);

// Said once, in plain words, so whoever runs this knows what is real and what stands in.
log.warn('No sign-in: whoever can reach this server can act as any creator or brand. Do not put real data behind it.');
log.warn(startupNotice(configFromEnv()));
log.warn('Direct offers: an agreed deal reserves its budget in the ledger at once. There is NO checkout step for it in this demo; in production the acceptance would create a payment that has to succeed first.');

// Everything that changes, here or in the worker, is announced on one Postgres channel. Each
// server instance listens and forwards to its own browsers.
const events = subscribe(databaseUrl, app.broadcast, (error) => log.warn({ err: error }, 'event listener error'));

const shutdown = async (signal: string): Promise<void> => {
  log.info({ signal }, 'shutting down');
  await app.fastify.close();
  await events.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.fastify.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 3000) });
