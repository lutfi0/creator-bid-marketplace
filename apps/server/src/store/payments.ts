import type { LocationEvidence } from '@bidbrief/domain';
import type { Client, PaymentIntent, Queryable } from '@bidbrief/infra';

/** SQL for payments, billing details and tax settings. */

export interface PaymentRow {
  id: string;
  campaign_id: string;
  advertiser_id: string;
  provider: string;
  provider_ref: string | null;
  client_secret: string | null;
  status: 'requires_payment' | 'requires_action' | 'succeeded' | 'failed';
  currency: string;
  net_minor: number;
  vat_minor: number;
  total_minor: number;
  vat_rate_bps: number;
  tax_treatment: string;
  tax_country: string;
  tax_evidence: LocationEvidence;
  card_brand: string | null;
  card_last4: string | null;
  failure_code: string | null;
  failure_message: string | null;
  demo_skipped: boolean;
  created_at: Date;
  paid_at: Date | null;
  /** The invoice as issued. Null until it has been frozen. */
  invoice: Invoice | null;
}

export interface Invoice {
  number: string;
  issuedAt: string;
  seller: unknown;
  buyer: { name: string; country: string; vatId: string | null };
  lines: { label: string; amountMinor: number }[];
  totalMinor: number;
  note: string;
}

export interface RefundRow {
  net_minor: number;
  vat_minor: number;
  provider_ref: string | null;
  status: 'succeeded' | 'failed';
  note: string | null;
  created_at: Date;
}

export interface BillingRow {
  id: string;
  name: string;
  country: string;
  billing_country: string | null;
  vat_id: string | null;
  company_name: string | null;
}

export interface CreatorTaxRow {
  id: string;
  audience_country: string;
  tax_country: string | null;
  vat_registered: boolean;
}

export interface Quote {
  netMinor: number;
  vatMinor: number;
  vatRateBps: number;
  treatment: string;
  country: string;
  evidence: LocationEvidence;
}

export async function getBilling(db: Queryable, advertiserId: string): Promise<BillingRow | null> {
  const { rows } = await db.query<BillingRow>('SELECT id, name, country, billing_country, vat_id, company_name FROM advertisers WHERE id = $1', [advertiserId]);
  return rows[0] ?? null;
}

export async function updateBilling(
  db: Queryable,
  advertiserId: string,
  input: { billingCountry: string; vatId: string | null; companyName: string | null },
): Promise<BillingRow | null> {
  const { rows } = await db.query<BillingRow>(
    `UPDATE advertisers SET billing_country = $2, vat_id = $3, company_name = $4 WHERE id = $1
     RETURNING id, name, country, billing_country, vat_id, company_name`,
    [advertiserId, input.billingCountry, input.vatId, input.companyName],
  );
  return rows[0] ?? null;
}

export async function getCreatorTax(db: Queryable, creatorId: string): Promise<CreatorTaxRow | null> {
  const { rows } = await db.query<CreatorTaxRow>('SELECT id, audience_country, tax_country, vat_registered FROM creators WHERE id = $1', [creatorId]);
  return rows[0] ?? null;
}

export async function updateCreatorTax(db: Queryable, creatorId: string, taxCountry: string, vatRegistered: boolean): Promise<CreatorTaxRow | null> {
  const { rows } = await db.query<CreatorTaxRow>(
    'UPDATE creators SET tax_country = $2, vat_registered = $3 WHERE id = $1 RETURNING id, audience_country, tax_country, vat_registered',
    [creatorId, taxCountry, vatRegistered],
  );
  return rows[0] ?? null;
}

export async function getPayment(db: Queryable, campaignId: string): Promise<PaymentRow | null> {
  return (await db.query<PaymentRow>('SELECT * FROM payments WHERE campaign_id = $1', [campaignId])).rows[0] ?? null;
}

/** Takes the row lock, so two webhooks for one payment are handled one after the other. */
export async function lockPaymentByRef(client: Client, providerRef: string): Promise<PaymentRow | null> {
  return (await client.query<PaymentRow>('SELECT * FROM payments WHERE provider_ref = $1 FOR UPDATE', [providerRef])).rows[0] ?? null;
}

export async function lockPayment(client: Client, campaignId: string): Promise<PaymentRow | null> {
  return (await client.query<PaymentRow>('SELECT * FROM payments WHERE campaign_id = $1 FOR UPDATE', [campaignId])).rows[0] ?? null;
}

export async function insertPayment(
  db: Queryable,
  input: { campaignId: string; advertiserId: string; provider: string; currency: string; quote: Quote; paid: boolean },
): Promise<PaymentRow> {
  const { rows } = await db.query<PaymentRow>(
    `INSERT INTO payments (campaign_id, advertiser_id, provider, status, currency, net_minor, vat_minor, total_minor,
                           vat_rate_bps, tax_treatment, tax_country, tax_evidence, paid_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CASE WHEN $13 THEN now() END)
     RETURNING *`,
    [
      input.campaignId,
      input.advertiserId,
      input.provider,
      input.paid ? 'succeeded' : 'requires_payment',
      input.currency,
      input.quote.netMinor,
      input.quote.vatMinor,
      input.quote.netMinor + input.quote.vatMinor,
      input.quote.vatRateBps,
      input.quote.treatment,
      input.quote.country,
      JSON.stringify(input.quote.evidence),
      input.paid,
    ],
  );
  return rows[0] as PaymentRow;
}

/** A new tax result for a payment that is not paid yet. */
export async function updatePaymentQuote(db: Queryable, paymentId: string, quote: Quote): Promise<PaymentRow> {
  const { rows } = await db.query<PaymentRow>(
    `UPDATE payments
        SET vat_minor = $2, total_minor = net_minor + $2, vat_rate_bps = $3, tax_treatment = $4, tax_country = $5, tax_evidence = $6
      WHERE id = $1 AND status <> 'succeeded' RETURNING *`,
    [paymentId, quote.vatMinor, quote.vatRateBps, quote.treatment, quote.country, JSON.stringify(quote.evidence)],
  );
  return rows[0] as PaymentRow;
}

export async function attachIntent(db: Queryable, paymentId: string, intent: PaymentIntent): Promise<PaymentRow> {
  const { rows } = await db.query<PaymentRow>('UPDATE payments SET provider_ref = $2, client_secret = $3 WHERE id = $1 RETURNING *', [
    paymentId,
    intent.id,
    intent.clientSecret,
  ]);
  return rows[0] as PaymentRow;
}

/** Writes an invoice once. A later call changes nothing. */
export async function freezeInvoice(db: Queryable, paymentId: string, invoice: Invoice): Promise<void> {
  await db.query('UPDATE payments SET invoice = $2 WHERE id = $1 AND invoice IS NULL', [paymentId, JSON.stringify(invoice)]);
}

/** Paid payments of a brand whose invoice has not been written down yet, with the campaign's title. */
export async function paymentsWithoutInvoice(db: Queryable, advertiserId: string): Promise<(PaymentRow & { title: string })[]> {
  const { rows } = await db.query<PaymentRow & { title: string }>(
    `SELECT p.*, c.title FROM payments p JOIN campaigns c ON c.id = p.campaign_id
      WHERE p.advertiser_id = $1 AND p.status = 'succeeded' AND p.invoice IS NULL`,
    [advertiserId],
  );
  return rows;
}

/** Writes what the provider says about the payment. `paid_at` is set once and kept. */
export async function recordIntentState(client: Client, paymentId: string, intent: PaymentIntent): Promise<PaymentRow> {
  const { rows } = await client.query<PaymentRow>(
    `UPDATE payments
        SET status = $2, card_brand = coalesce($3, card_brand), card_last4 = coalesce($4, card_last4),
            failure_code = $5, failure_message = $6, demo_skipped = $7,
            paid_at = CASE WHEN $2 = 'succeeded' THEN coalesce(paid_at, now()) END
      WHERE id = $1 RETURNING *`,
    [paymentId, intent.status, intent.card?.brand ?? null, intent.card?.last4 ?? null, intent.failure?.code ?? null, intent.failure?.message ?? null, intent.demo],
  );
  return rows[0] as PaymentRow;
}

/**
 * Opens a paid campaign. Bidding time starts now for a campaign that was published with a
 * duration; one with a fixed date keeps it. Returns false when the campaign was open already.
 */
export async function openPaidCampaign(client: Client, campaignId: string): Promise<boolean> {
  const { rowCount } = await client.query(
    `UPDATE campaigns
        SET status = 'open',
            bidding_deadline = CASE WHEN bidding_seconds IS NOT NULL THEN now() + make_interval(secs => bidding_seconds) ELSE bidding_deadline END
      WHERE id = $1 AND status = 'unpaid'`,
    [campaignId],
  );
  return (rowCount ?? 0) > 0;
}

export async function markUnpaid(client: Client, campaignId: string, biddingSeconds: number | null): Promise<void> {
  await client.query(`UPDATE campaigns SET status = 'unpaid', bidding_seconds = $2 WHERE id = $1`, [campaignId, biddingSeconds]);
}

/** True the first time an event id is seen. A provider may deliver the same webhook twice. */
export async function rememberEvent(client: Client, eventId: string, type: string): Promise<boolean> {
  const { rowCount } = await client.query('INSERT INTO payment_events (event_id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING', [eventId, type]);
  return (rowCount ?? 0) > 0;
}

export async function getRefund(db: Queryable, paymentId: string): Promise<RefundRow | null> {
  const { rows } = await db.query<RefundRow>('SELECT net_minor, vat_minor, provider_ref, status, note, created_at FROM payment_refunds WHERE payment_id = $1', [
    paymentId,
  ]);
  return rows[0] ?? null;
}
