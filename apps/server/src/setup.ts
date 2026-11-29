import { DEFAULT_FEE_BPS } from '@bidbrief/domain';
import { createPool, rebuildConceptVectors, runMigrations } from '@bidbrief/infra';
import { pino } from 'pino';
import { seedDemoData } from './seed';

/**
 * Runs before the server and the worker start: applies migrations, and adds demo data when asked
 * to (SEED_DEMO_DATA=true or --seed) and the database is still empty. Safe to run again.
 */

const log = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { service: 'setup' } });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  log.fatal('Missing environment variable DATABASE_URL');
  process.exit(1);
}

const pool = createPool(databaseUrl, 2);
try {
  const applied = await runMigrations(pool);
  log.info({ applied }, applied.length > 0 ? 'migrations applied' : 'schema is up to date');

  if (process.env.SEED_DEMO_DATA === 'true' || process.argv.includes('--seed')) {
    const seeded = await seedDemoData(pool, Number(process.env.PLATFORM_FEE_BPS ?? DEFAULT_FEE_BPS));
    log.info(seeded ?? {}, seeded ? 'demo data added' : 'database already has data, nothing seeded');
  }

  const rebuilt = await rebuildConceptVectors(pool);
  log.info({ rebuilt }, 'creator concept vectors rebuilt');
} catch (error) {
  log.fatal({ err: error }, 'setup failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
