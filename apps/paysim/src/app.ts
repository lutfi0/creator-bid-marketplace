import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { signWebhook, WEBHOOK_SIGNATURE_HEADER } from '@bidbrief/infra/webhook';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

/**
 * A payment provider that charges nothing.
 *
 * It behaves like the real ones where it matters to the application around it:
 *
 * - a payment is an "intent" with an amount, created by the server with a secret key
 * - the card goes from the browser straight to the provider, with a per-payment client secret,
 *   and never passes through the application server
 * - some cards need a second step at the bank before the payment goes through
 * - the result is reported to the application with a signed webhook, a moment later, and is
 *   retried when the application does not answer
 * - repeated requests with the same idempotency key do the thing once
 *
 * Which card does what is fixed, as in a real provider's test mode. See TEST_CARDS.
 */

export interface PaysimOptions {
  apiKey: string;
  webhookUrl: string | null;
  webhookSecret: string;
  /** Intents are written here after every change, so a restart does not forget them. */
  stateFile?: string | null;
  webhookDelayMs?: number;
  logger?: boolean;
  /** Tests replace the HTTP call that delivers a webhook. */
  deliver?: (url: string, body: string, signature: string) => Promise<boolean>;
}

type Status = 'requires_payment_method' | 'requires_action' | 'succeeded';

interface Intent {
  id: string;
  client_secret: string;
  status: Status;
  amount: number;
  currency: string;
  metadata: Record<string, string>;
  card: { brand: string; last4: string } | null;
  last_payment_error: { code: string; message: string } | null;
  /** True when completed without a card, with the demo shortcut. */
  demo: boolean;
  amount_refunded: number;
  created: number;
}

interface Refund {
  id: string;
  payment_intent: string;
  amount: number;
  status: 'succeeded';
  created: number;
}

interface State {
  intents: Record<string, Intent>;
  refunds: Record<string, Refund>;
  /** Idempotency key to the id of what it created. */
  keys: Record<string, string>;
}

export const TEST_CARDS: Record<string, 'success' | 'needs_action' | 'declined' | 'insufficient_funds'> = {
  '4242424242424242': 'success',
  '4000002760003184': 'needs_action',
  '4000000000000002': 'declined',
  '4000000000009995': 'insufficient_funds',
};

class ProviderError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const id = (prefix: string): string => `${prefix}_${randomBytes(12).toString('hex')}`;

export function buildPaysim(options: PaysimOptions): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 64 * 1024 });
  const state = load(options.stateFile ?? null);
  const delay = options.webhookDelayMs ?? 400;

  const save = (): void => {
    if (!options.stateFile) return;
    try {
      writeFileSync(options.stateFile, JSON.stringify(state));
    } catch (error) {
      app.log.warn({ err: error }, 'could not write the state file; intents live in memory only');
    }
  };

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ProviderError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message } });
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    return reply.status(status).send({ error: { code: status < 500 ? 'invalid_request' : 'api_error', message: (error as Error).message } });
  });

  // The bank approval page posts an ordinary HTML form.
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(String(body))));
  });

  // The checkout page may be served from another origin in development. Card data is only ever
  // accepted together with a client secret, so allowing any origin gives nothing away.
  app.addHook('onRequest', async (request, reply) => {
    void reply.header('access-control-allow-origin', '*').header('access-control-allow-headers', 'content-type').header('access-control-allow-methods', 'GET, POST, OPTIONS');
    if (request.method === 'OPTIONS') return reply.status(204).send();
  });

  /* Who is asking */

  const requireKey = (request: FastifyRequest): void => {
    if (request.headers.authorization !== `Bearer ${options.apiKey}`) throw new ProviderError(401, 'invalid_api_key', 'The secret key is missing or wrong.');
  };

  const find = (intentId: string): Intent => {
    const intent = state.intents[intentId];
    if (!intent) throw new ProviderError(404, 'resource_missing', `No such payment intent: ${intentId}`);
    return intent;
  };

  /** The browser proves it may touch an intent with the secret the server gave it. */
  const findWithSecret = (intentId: string, secret: unknown): Intent => {
    const intent = find(intentId);
    if (typeof secret !== 'string' || secret !== intent.client_secret) throw new ProviderError(401, 'invalid_client_secret', 'The client secret does not match this payment.');
    return intent;
  };

  /** What the browser may see: everything except the metadata the server attached. */
  const publicView = (intent: Intent, extra: Record<string, unknown> = {}) => ({
    id: intent.id,
    client_secret: intent.client_secret,
    status: intent.status,
    amount: intent.amount,
    currency: intent.currency,
    card: intent.card,
    last_payment_error: intent.last_payment_error,
    demo: intent.demo,
    ...extra,
  });

  /* Webhooks */

  const deliver =
    options.deliver ??
    (async (url: string, body: string, signature: string): Promise<boolean> => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [WEBHOOK_SIGNATURE_HEADER]: signature },
        body,
        signal: AbortSignal.timeout(5000),
      });
      return response.ok;
    });

  const timers = new Set<NodeJS.Timeout>();
  app.addHook('onClose', async () => {
    for (const timer of timers) clearTimeout(timer);
  });

  /** Reports the intent's state to the application, after a short delay, retrying a few times. */
  const notify = (intent: Intent): void => {
    if (!options.webhookUrl) return;
    const url = options.webhookUrl;
    const type =
      intent.status === 'succeeded' ? 'payment_intent.succeeded' : intent.status === 'requires_action' ? 'payment_intent.requires_action' : 'payment_intent.payment_failed';
    const body = JSON.stringify({ id: id('evt'), type, created: Math.floor(Date.now() / 1000), data: { object: { ...intent } } });

    const attempt = (number: number): void => {
      const timer = setTimeout(
        () => {
          timers.delete(timer);
          // Signed at sending time, so a retry is not refused for being old.
          deliver(url, body, signWebhook(body, options.webhookSecret))
            .then((ok) => {
              if (!ok && number < 5) attempt(number + 1);
            })
            .catch(() => {
              if (number < 5) attempt(number + 1);
            });
        },
        number === 0 ? delay : Math.min(30_000, 1000 * 2 ** number),
      );
      timers.add(timer);
    };
    attempt(0);
  };

  /* The server's side: needs the secret key */

  app.get('/health', async () => ({ ok: true, simulated: true }));

  app.post('/v1/payment_intents', async (request) => {
    requireKey(request);
    const body = (request.body ?? {}) as { amount?: unknown; currency?: unknown; metadata?: Record<string, string> };
    const key = request.headers['idempotency-key'];
    if (typeof key === 'string' && state.keys[key]) return find(state.keys[key]);
    if (!Number.isInteger(body.amount) || (body.amount as number) <= 0) throw new ProviderError(400, 'parameter_invalid', 'amount must be a positive whole number of minor units.');
    if (typeof body.currency !== 'string' || !/^[A-Za-z]{3}$/.test(body.currency)) throw new ProviderError(400, 'parameter_invalid', 'currency must be a three-letter code.');

    const intent: Intent = {
      id: id('pi'),
      client_secret: id('pi_secret'),
      status: 'requires_payment_method',
      amount: body.amount as number,
      currency: body.currency.toUpperCase(),
      metadata: body.metadata ?? {},
      card: null,
      last_payment_error: null,
      demo: false,
      amount_refunded: 0,
      created: Math.floor(Date.now() / 1000),
    };
    state.intents[intent.id] = intent;
    if (typeof key === 'string') state.keys[key] = intent.id;
    save();
    return intent;
  });

  app.post('/v1/payment_intents/:id', async (request) => {
    requireKey(request);
    const intent = find((request.params as { id: string }).id);
    const { amount } = (request.body ?? {}) as { amount?: unknown };
    if (intent.status === 'succeeded') throw new ProviderError(400, 'intent_already_paid', 'A paid intent cannot be changed.');
    if (!Number.isInteger(amount) || (amount as number) <= 0) throw new ProviderError(400, 'parameter_invalid', 'amount must be a positive whole number of minor units.');
    intent.amount = amount as number;
    save();
    return intent;
  });

  app.get('/v1/payment_intents/:id', async (request) => {
    const params = request.params as { id: string };
    const secret = (request.query as { client_secret?: string }).client_secret;
    if (secret) return publicView(findWithSecret(params.id, secret));
    requireKey(request);
    return find(params.id);
  });

  /**
   * The demo shortcut: marks an intent as paid without a card. It needs the secret key, so only
   * the application server can call it, and the application only does when its demo mode is on.
   * A real provider has nothing like this.
   */
  app.post('/v1/payment_intents/:id/demo_complete', async (request) => {
    requireKey(request);
    const intent = find((request.params as { id: string }).id);
    if (intent.status !== 'succeeded') {
      intent.status = 'succeeded';
      intent.demo = true;
      intent.last_payment_error = null;
      save();
      notify(intent);
    }
    return intent;
  });

  app.post('/v1/refunds', async (request) => {
    requireKey(request);
    const body = (request.body ?? {}) as { payment_intent?: unknown; amount?: unknown };
    const key = request.headers['idempotency-key'];
    if (typeof key === 'string' && state.keys[key] && state.refunds[state.keys[key]]) return state.refunds[state.keys[key]];
    const intent = find(String(body.payment_intent ?? ''));
    if (intent.status !== 'succeeded') throw new ProviderError(400, 'intent_not_paid', 'Only a paid intent can be refunded.');
    if (!Number.isInteger(body.amount) || (body.amount as number) <= 0) throw new ProviderError(400, 'parameter_invalid', 'amount must be a positive whole number of minor units.');
    if (intent.amount_refunded + (body.amount as number) > intent.amount) throw new ProviderError(400, 'refund_exceeds_charge', 'The refund is larger than what is left of the payment.');

    const refund: Refund = { id: id('re'), payment_intent: intent.id, amount: body.amount as number, status: 'succeeded', created: Math.floor(Date.now() / 1000) };
    intent.amount_refunded += refund.amount;
    state.refunds[refund.id] = refund;
    if (typeof key === 'string') state.keys[key] = refund.id;
    save();
    return refund;
  });

  /* The browser's side: needs the client secret of the one payment */

  app.post('/v1/payment_intents/:id/confirm', async (request) => {
    const body = (request.body ?? {}) as { client_secret?: unknown; card?: { number?: string; exp?: string; cvc?: string; name?: string }; return_url?: unknown };
    const intent = findWithSecret((request.params as { id: string }).id, body.client_secret);
    if (intent.status === 'succeeded') return publicView(intent);

    const number = String(body.card?.number ?? '').replace(/[\s-]/g, '');
    const problem = cardProblem(number, String(body.card?.exp ?? ''), String(body.card?.cvc ?? ''), String(body.card?.name ?? ''));
    if (problem) throw new ProviderError(402, problem.code, problem.message);

    intent.card = { brand: number.startsWith('4') ? 'visa' : number.startsWith('5') ? 'mastercard' : 'card', last4: number.slice(-4) };
    intent.demo = false;
    const outcome = TEST_CARDS[number];
    let extra: Record<string, unknown> = {};

    if (outcome === 'success') {
      intent.status = 'succeeded';
      intent.last_payment_error = null;
    } else if (outcome === 'needs_action') {
      intent.status = 'requires_action';
      intent.last_payment_error = null;
      const returnUrl = safeReturnUrl(body.return_url);
      // Relative, so it works behind whatever path the provider is reached through.
      extra = { next_action: { type: 'redirect', url: `v1/payment_intents/${intent.id}/authorize?client_secret=${intent.client_secret}&return_url=${encodeURIComponent(returnUrl)}` } };
    } else {
      intent.status = 'requires_payment_method';
      intent.last_payment_error =
        outcome === 'insufficient_funds'
          ? { code: 'insufficient_funds', message: 'The card has insufficient funds.' }
          : outcome === 'declined'
            ? { code: 'card_declined', message: 'The card was declined.' }
            : { code: 'test_card_required', message: 'This is a simulated provider. Only its test cards work here.' };
    }
    save();
    notify(intent);
    return publicView(intent, extra);
  });

  /** The page a bank would show: approve the payment or refuse it. */
  app.get('/v1/payment_intents/:id/authorize', async (request, reply) => {
    const query = request.query as { client_secret?: string; return_url?: string };
    const intent = findWithSecret((request.params as { id: string }).id, query.client_secret);
    return reply.type('text/html; charset=utf-8').send(bankPage(intent, safeReturnUrl(query.return_url)));
  });

  app.post('/v1/payment_intents/:id/authorize', async (request, reply: FastifyReply) => {
    const body = (request.body ?? {}) as { client_secret?: string; decision?: string; return_url?: string };
    const intent = findWithSecret((request.params as { id: string }).id, body.client_secret);
    if (intent.status === 'requires_action') {
      if (body.decision === 'approve') {
        intent.status = 'succeeded';
        intent.last_payment_error = null;
      } else {
        intent.status = 'requires_payment_method';
        intent.last_payment_error = { code: 'authentication_failed', message: 'The payment was not approved at the bank.' };
      }
      save();
      notify(intent);
    }
    return reply.redirect(safeReturnUrl(body.return_url), 303);
  });

  return app;
}

function load(file: string | null): State {
  if (file && existsSync(file)) {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as State;
    } catch {
      // A broken file is not worth refusing to start for.
    }
  }
  return { intents: {}, refunds: {}, keys: {} };
}

/** Checks the card the way a provider does before it even asks the bank. */
function cardProblem(number: string, exp: string, cvc: string, name: string): { code: string; message: string } | null {
  if (!/^\d{13,19}$/.test(number) || !luhn(number)) return { code: 'incorrect_number', message: 'The card number is not valid.' };
  const match = /^(\d{1,2})\s*\/\s*(\d{2}|\d{4})$/.exec(exp.trim());
  if (!match) return { code: 'invalid_expiry', message: 'The expiry date should look like 12/30.' };
  const month = Number(match[1]);
  const year = Number(match[2]) + (match[2]?.length === 2 ? 2000 : 0);
  if (month < 1 || month > 12) return { code: 'invalid_expiry', message: 'The expiry month is not valid.' };
  const now = new Date();
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) return { code: 'expired_card', message: 'The card has expired.' };
  if (!/^\d{3,4}$/.test(cvc)) return { code: 'incorrect_cvc', message: 'The security code should be 3 or 4 digits.' };
  if (name.trim().length < 2) return { code: 'incomplete_name', message: 'Enter the name on the card.' };
  return null;
}

function luhn(number: string): boolean {
  let sum = 0;
  for (let i = 0; i < number.length; i += 1) {
    let digit = Number(number[number.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/** Only a path on the site the customer came from. Never another site: that would be an open redirect. */
function safeReturnUrl(value: unknown): string {
  return typeof value === 'string' && /^\/(?!\/)[\w\-./?=&%#]*$/.test(value) ? value : '/';
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string);
}

function bankPage(intent: Intent, returnUrl: string): string {
  const amount = `${(intent.amount / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${intent.currency}`;
  const done = intent.status !== 'requires_action';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Approve payment · Simulated bank</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif; background: Canvas; color: CanvasText; }
  main { width: min(420px, calc(100vw - 32px)); padding: 28px; border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); border-radius: 16px; }
  .tag { display: inline-block; padding: 2px 10px; border-radius: 999px; background: color-mix(in srgb, CanvasText 10%, transparent); font-size: 13px; }
  h1 { margin: 14px 0 6px; font-size: 22px; }
  .amount { font-size: 30px; font-weight: 600; margin: 14px 0; font-variant-numeric: tabular-nums; }
  p { margin: 0 0 8px; opacity: .8; }
  form { display: grid; gap: 10px; margin-top: 20px; }
  button, a.button { min-height: 46px; border-radius: 12px; border: 1px solid CanvasText; font: inherit; font-weight: 600; cursor: pointer; text-align: center; text-decoration: none; line-height: 46px; }
  button[value=approve], a.button { background: CanvasText; color: Canvas; }
  button[value=decline] { background: none; color: CanvasText; }
</style>
</head>
<body>
<main>
  <span class="tag">Simulated bank · no money moves</span>
  <h1>${done ? 'This payment has been answered' : 'Approve this payment?'}</h1>
  <p>Card ending in ${escapeHtml(intent.card?.last4 ?? '····')}</p>
  <div class="amount">${escapeHtml(amount)}</div>
  ${
    done
      ? `<a class="button" href="${escapeHtml(returnUrl)}">Back to the shop</a>`
      : `<p>A real bank would ask for a code or a fingerprint here. This stand-in asks you directly.</p>
  <form method="post" action="">
    <input type="hidden" name="client_secret" value="${escapeHtml(intent.client_secret)}">
    <input type="hidden" name="return_url" value="${escapeHtml(returnUrl)}">
    <button type="submit" name="decision" value="approve">Approve</button>
    <button type="submit" name="decision" value="decline">Refuse</button>
  </form>`
  }
</main>
</body>
</html>`;
}
