import { verifyWebhook } from './webhook';
import { withTransaction, type Pool } from './db';

/**
 * Taking money from a brand's card.
 *
 * The server never sees a card number. It asks the provider for a payment ("intent") of a given
 * amount and hands the browser a secret for it. The browser sends the card to the provider with
 * that secret. The provider tells the server how it ended with a signed webhook.
 *
 * `PaymentProvider` is the whole of what the server needs from a provider. `PaysimProvider` talks
 * to the simulated provider in apps/paysim. A real provider is a second class with the same four
 * methods; nothing else in the server would change.
 */

export type IntentStatus = 'requires_payment' | 'requires_action' | 'succeeded' | 'failed';

export interface PaymentIntent {
  id: string;
  /** Given to the browser so it can pay this intent and no other. */
  clientSecret: string;
  status: IntentStatus;
  amountMinor: number;
  currency: string;
  card: { brand: string; last4: string } | null;
  failure: { code: string; message: string } | null;
  /** True when the payment was completed without a card, with the provider's demo shortcut. */
  demo: boolean;
}

export interface PaymentProvider {
  /** Stored with each payment, so it is known later who holds it. */
  readonly name: string;
  createIntent(input: { amountMinor: number; currency: string; metadata: Record<string, string>; idempotencyKey: string }): Promise<PaymentIntent>;
  /** The amount can change until the intent is paid, for example when the tax country is confirmed. */
  updateIntent(id: string, amountMinor: number): Promise<PaymentIntent>;
  retrieveIntent(id: string): Promise<PaymentIntent>;
  refund(input: { intentId: string; amountMinor: number; idempotencyKey: string }): Promise<{ id: string }>;
  /**
   * Checks the signature of a webhook and reads it. Null means the message is not from the
   * provider, or was changed on the way, and must be ignored.
   */
  readWebhook(rawBody: string, signature: string | undefined): { eventId: string; type: string; intent: PaymentIntent } | null;
  /**
   * Completes an intent without a card. Only a simulated provider has this; it exists so the demo
   * can be walked through without typing a card number. The provider still sends its webhook, so
   * the server handles it exactly like a real payment.
   */
  completeForDemo?(id: string): Promise<PaymentIntent>;
}

/** The provider answered, and said no. `code` is the provider's own. */
export class PaymentProviderError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface PaysimIntent {
  id: string;
  client_secret: string;
  status: 'requires_payment_method' | 'requires_action' | 'succeeded';
  amount: number;
  currency: string;
  card: { brand: string; last4: string } | null;
  last_payment_error: { code: string; message: string } | null;
  demo: boolean;
}

/** HTTP client for the simulated provider. Its API is shaped like the ones real providers have. */
export class PaysimProvider implements PaymentProvider {
  readonly name = 'paysim';

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly webhookSecret: string,
    private readonly timeoutMs = 5000,
  ) {}

  readWebhook(rawBody: string, signature: string | undefined): { eventId: string; type: string; intent: PaymentIntent } | null {
    if (!verifyWebhook(rawBody, signature, this.webhookSecret)) return null;
    try {
      const event = JSON.parse(rawBody) as { id: string; type: string; data: { object: PaysimIntent } };
      if (typeof event.id !== 'string' || !event.data?.object?.id) return null;
      return { eventId: event.id, type: event.type, intent: toIntent(event.data.object) };
    } catch {
      return null;
    }
  }

  async createIntent(input: { amountMinor: number; currency: string; metadata: Record<string, string>; idempotencyKey: string }): Promise<PaymentIntent> {
    return toIntent(
      await this.request<PaysimIntent>('POST', '/v1/payment_intents', { amount: input.amountMinor, currency: input.currency, metadata: input.metadata }, input.idempotencyKey),
    );
  }

  async updateIntent(id: string, amountMinor: number): Promise<PaymentIntent> {
    return toIntent(await this.request<PaysimIntent>('POST', `/v1/payment_intents/${id}`, { amount: amountMinor }));
  }

  async retrieveIntent(id: string): Promise<PaymentIntent> {
    return toIntent(await this.request<PaysimIntent>('GET', `/v1/payment_intents/${id}`));
  }

  async refund(input: { intentId: string; amountMinor: number; idempotencyKey: string }): Promise<{ id: string }> {
    return this.request<{ id: string }>('POST', '/v1/refunds', { payment_intent: input.intentId, amount: input.amountMinor }, input.idempotencyKey);
  }

  async completeForDemo(id: string): Promise<PaymentIntent> {
    return toIntent(await this.request<PaysimIntent>('POST', `/v1/payment_intents/${id}/demo_complete`, {}));
  }

  private async request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new PaymentProviderError(503, 'provider_unreachable', `The payment provider could not be reached: ${(error as Error).message}`);
    }
    const payload = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    if (!response.ok) {
      throw new PaymentProviderError(response.status, payload?.error?.code ?? 'provider_error', payload?.error?.message ?? `HTTP ${response.status}`);
    }
    return payload as T;
  }
}

function toIntent(raw: PaysimIntent): PaymentIntent {
  return {
    id: raw.id,
    clientSecret: raw.client_secret,
    // A declined card leaves the intent waiting for another card, with the reason attached.
    status: raw.status === 'requires_payment_method' ? (raw.last_payment_error ? 'failed' : 'requires_payment') : raw.status,
    amountMinor: raw.amount,
    currency: raw.currency,
    card: raw.card,
    failure: raw.last_payment_error,
    demo: raw.demo,
  };
}

export interface RefundSummary {
  refunded: number;
  failed: number;
}

/** After this many failed tries a refund is left for a person to look at. */
const MAX_REFUND_ATTEMPTS = 5;

/**
 * Sends unspent budget back to the brand for every closed campaign that still waits for it.
 *
 * The close itself decides the amount (`campaigns.refund_minor`) and books it in the ledger. This
 * is the matching movement at the payment provider: the net refund plus its share of the VAT that
 * was charged. One row in `payment_refunds` per payment makes it happen once, and the payment is
 * locked while it is sent, so two runs side by side cannot both send it. The campaign id is the
 * provider's idempotency key, so a crash between the call and the row does not refund twice.
 *
 * Payments from the demo seed never went through a provider. Their refund is recorded here
 * without a call, and the row says so.
 */
export async function refundClosedCampaigns(pool: Pool, provider: PaymentProvider | null, limit = 50): Promise<RefundSummary> {
  const summary: RefundSummary = { refunded: 0, failed: 0 };
  const { rows } = await pool.query<{
    payment_id: string;
    campaign_id: string;
    provider: string;
    provider_ref: string | null;
    refund_minor: number;
    vat_rate_bps: number;
    net_minor: number;
    paid_vat_minor: number;
    attempts: number | null;
  }>(
    `SELECT p.id AS payment_id, c.id AS campaign_id, p.provider, p.provider_ref, c.refund_minor, p.vat_rate_bps, p.net_minor, p.vat_minor AS paid_vat_minor, r.attempts
       FROM campaigns c
       JOIN payments p ON p.campaign_id = c.id AND p.status = 'succeeded'
       LEFT JOIN payment_refunds r ON r.payment_id = p.id
      WHERE c.status = 'closed' AND c.refund_minor > 0
        AND (r.id IS NULL OR (r.status = 'failed' AND r.attempts < $2))
      ORDER BY c.closed_at
      LIMIT $1`,
    [limit, MAX_REFUND_ATTEMPTS],
  );

  for (const row of rows) {
    const sent = await withTransaction(pool, async (client) => {
      // Another run holds the payment: it is sending this refund. Leave it to that one.
      const lock = await client.query('SELECT 1 FROM payments WHERE id = $1 FOR NO KEY UPDATE SKIP LOCKED', [row.payment_id]);
      if (lock.rowCount === 0) return null;
      // Or it finished between the list above and the lock.
      const latest = await client.query<{ attempts: number }>('SELECT attempts FROM payment_refunds WHERE payment_id = $1', [row.payment_id]);
      if ((latest.rows[0]?.attempts ?? null) !== row.attempts) return null;

      // Returned VAT is what was charged minus the VAT on what was spent, so the VAT kept equals the
      // rate applied to the spend exactly. Rounding the returned part on its own can be a cent off.
      const vatOnSpend = Math.floor(((row.net_minor - row.refund_minor) * row.vat_rate_bps + 5000) / 10_000);
      const vatMinor = Math.max(0, row.paid_vat_minor - vatOnSpend);
      let status: 'succeeded' | 'failed' = 'succeeded';
      let providerRef: string | null = null;
      let note: string | null = null;

      if (row.provider === 'seed' || row.provider === 'none' || !row.provider_ref) {
        note = 'Recorded without a provider call: this payment is demo history or was made with payments switched off.';
      } else if (!provider || provider.name !== row.provider) {
        // Not this process's provider. Leave it for one that is configured for it.
        return null;
      } else {
        try {
          providerRef = (await provider.refund({ intentId: row.provider_ref, amountMinor: row.refund_minor + vatMinor, idempotencyKey: `refund:${row.campaign_id}` })).id;
        } catch (error) {
          status = 'failed';
          note = (error as Error).message;
        }
      }

      await client.query(
        `INSERT INTO payment_refunds (payment_id, net_minor, vat_minor, provider_ref, status, note)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (payment_id) DO UPDATE
            SET status = EXCLUDED.status, provider_ref = EXCLUDED.provider_ref, note = EXCLUDED.note,
                attempts = payment_refunds.attempts + 1`,
        [row.payment_id, row.refund_minor, vatMinor, providerRef, status, note],
      );
      return status;
    });
    if (sent === 'succeeded') summary.refunded += 1;
    else if (sent === 'failed') summary.failed += 1;
  }
  return summary;
}
