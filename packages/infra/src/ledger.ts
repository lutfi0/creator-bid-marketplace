/**
 * A small client for the Formance ledger (v2 HTTP API).
 *
 * The marketplace database decides who gets what. The ledger records the money that moves
 * because of it, as double-entry postings between accounts.
 */

export interface Posting {
  /** Minor units. */
  amount: number;
  /** For example "EUR/2": the currency and its number of decimals. */
  asset: string;
  source: string;
  destination: string;
}

export interface LedgerTransaction {
  postings: Posting[];
  /** Unique per ledger. A second line of defence against booking the same thing twice. */
  reference: string;
  metadata: Record<string, string>;
}

export type PostResult = { ok: true; transactionId: number | null } | { ok: false; error: string; retryable: boolean };

export interface Ledger {
  post(idempotencyKey: string, transaction: LedgerTransaction): Promise<PostResult>;
}

export class FormanceLedger implements Ledger {
  private ready = false;

  constructor(
    private readonly baseUrl: string,
    private readonly ledgerName: string,
    private readonly timeoutMs = 5000,
  ) {}

  async post(idempotencyKey: string, transaction: LedgerTransaction): Promise<PostResult> {
    try {
      await this.ensureLedger();
      const response = await this.request('POST', `/v2/${this.ledgerName}/transactions`, transaction, {
        'Idempotency-Key': idempotencyKey,
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: { id?: number };
        errorCode?: string;
        errorMessage?: string;
      };

      if (response.ok) return { ok: true, transactionId: body.data?.id ?? null };
      // The reference is already booked: an earlier attempt succeeded and its answer was lost.
      if (body.errorCode === 'CONFLICT') return { ok: true, transactionId: null };
      return {
        ok: false,
        error: `${body.errorCode ?? response.status}: ${body.errorMessage ?? response.statusText}`,
        retryable: response.status >= 500,
      };
    } catch (error) {
      return { ok: false, error: (error as Error).message, retryable: true };
    }
  }

  /** Creating a ledger that exists is not an error, so this is safe to call from any process. */
  private async ensureLedger(): Promise<void> {
    if (this.ready) return;
    const response = await this.request('POST', `/v2/${this.ledgerName}`, {});
    if (!response.ok && response.status !== 400 && response.status !== 409) {
      throw new Error(`Could not create ledger "${this.ledgerName}": HTTP ${response.status}`);
    }
    this.ready = true;
  }

  private request(method: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(`${this.baseUrl}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }
}

/** Ledger addresses allow letters, digits and underscores per segment, so the dashes of a UUID go. */
export function account(...segments: string[]): string {
  return segments.map((segment) => segment.replaceAll('-', '')).join(':');
}

export function asset(currency: string): string {
  return `${currency}/2`;
}
