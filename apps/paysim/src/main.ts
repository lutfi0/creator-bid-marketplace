import { buildPaysim } from './app';

/**
 * The simulated payment provider.
 *
 *   PORT                    where it listens (4242)
 *   PAYSIM_API_KEY          the secret key the application server sends
 *   PAYMENT_WEBHOOK_URL     where results are reported, e.g. http://server:3000/api/webhooks/payments
 *   PAYMENT_WEBHOOK_SECRET  shared secret the reports are signed with
 *   PAYSIM_STATE_FILE       where intents are kept between restarts (optional)
 *   PAYSIM_WEBHOOK_DELAY_MS how long after a payment the report is sent (400)
 */
const app = buildPaysim({
  apiKey: process.env.PAYSIM_API_KEY ?? 'sk_test_bidbrief',
  webhookUrl: process.env.PAYMENT_WEBHOOK_URL ?? null,
  webhookSecret: process.env.PAYMENT_WEBHOOK_SECRET ?? 'whsec_local_only',
  stateFile: process.env.PAYSIM_STATE_FILE ?? null,
  webhookDelayMs: Number(process.env.PAYSIM_WEBHOOK_DELAY_MS ?? 400),
  logger: true,
});

app.log.warn('SIMULATED PAYMENT PROVIDER: no card is charged and no money moves. It exists so the checkout can be used end to end without a real provider.');

const stop = async (): Promise<void> => {
  await app.close();
  process.exit(0);
};
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());

await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 4242) });
