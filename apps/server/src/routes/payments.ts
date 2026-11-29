import {
  assessLocation,
  countryName,
  isoCountry,
  isValidVatIdFormat,
  MARKETS,
  normalizeVatId,
  PLATFORM_COUNTRY,
  vatAmountMinor,
  vatIdExample,
  vatOnCampaign,
  vatOnPayout,
  type LocationEvidence,
} from '@bidbrief/domain';
import {
  dispatchOutbox,
  enqueue,
  PaymentProviderError,
  publish,
  reserveTransaction,
  withTransaction,
  type CampaignRow,
  type Client,
  type PaymentIntent,
} from '@bidbrief/infra';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, conflict, invalid, notFound } from '../errors';
import { ipCountryOf } from '../services/geo';
import { advertiserCampaignParams, idParam } from '../schemas';
import * as store from '../store';
import * as payments from '../store/payments';
import type { PaymentRow, Quote } from '../store/payments';

/**
 * Paying for a campaign, the tax on it, and the billing details both sides keep.
 *
 * What is real here and what is not:
 *
 * - The flow is the one a real provider gives you: an intent per payment, the card goes from the
 *   browser to the provider, the result comes back as a signed webhook, and the campaign opens
 *   only when that webhook says the money is there.
 * - The provider is simulated (apps/paysim). No card is charged. The provider sits behind the
 *   `PaymentProvider` interface, so a real one replaces it without touching this file.
 * - "Skip payment" is a demo shortcut. It asks the simulated provider to complete the intent
 *   without a card; the provider then sends its normal webhook. It is refused unless demo access
 *   is on.
 */

/** Who issues the invoices. Invented, like everything else about the company. */
const SELLER = { name: 'BidBrief GmbH (demo)', address: 'Speicherstadt 1, 20457 Hamburg, Germany', vatId: 'DE000000000' };

/** The cards the simulated provider knows, shown on the checkout page. */
const TEST_CARDS = [
  { number: '4242 4242 4242 4242', outcome: 'Succeeds' },
  { number: '4000 0027 6000 3184', outcome: 'Asks for approval at the bank first' },
  { number: '4000 0000 0000 0002', outcome: 'Is declined' },
  { number: '4000 0000 0000 9995', outcome: 'Is declined for insufficient funds' },
];

const market = z.enum(MARKETS);
const device = z.object({ timeZone: z.string().max(64).nullish(), locale: z.string().max(35).nullish() }).optional();
const locationInput = z.object({
  device,
  /** Demo only: pretend the request comes from this country. */
  simulateIpCountry: z.string().regex(/^[A-Za-z]{2}$/).nullish(),
  /** The customer's answer when profile and network disagree. */
  confirmedCountry: z.string().regex(/^[A-Za-z]{2}$/).nullish(),
});
const billingInput = z.object({
  billingCountry: market,
  vatId: z.string().trim().max(24).nullish(),
  companyName: z.string().trim().max(120).nullish(),
});
const creatorTaxInput = locationInput.extend({ taxCountry: market, vatRegistered: z.boolean() });

type LocationInput = z.infer<typeof locationInput>;

function geoOptions(deps: Deps) {
  return { trustedHeader: deps.geoHeader ?? null, provider: deps.geo ?? null, allowSimulation: deps.demoAccess === true };
}

async function evidenceFor(request: FastifyRequest, deps: Deps, profileCountry: string, input: LocationInput = {}): Promise<LocationEvidence> {
  const ip = await ipCountryOf(request, geoOptions(deps), input.simulateIpCountry);
  return assessLocation({
    profileCountry,
    ipCountry: ip.country,
    ipDetail: ip.detail,
    device: input.device ? { timeZone: input.device.timeZone ?? null, locale: input.device.locale ?? null } : undefined,
    confirmedCountry: input.confirmedCountry ?? null,
  });
}

/** What a campaign costs with tax, for this brand and this request. */
async function quoteFor(request: FastifyRequest, deps: Deps, billing: payments.BillingRow, netMinor: number, input: LocationInput = {}): Promise<Quote> {
  const evidence = await evidenceFor(request, deps, billing.billing_country ?? billing.country, input);
  // A VAT id belongs to the billing country. If the tax country ends up being another one, it does not count.
  const hasVatId = !!billing.vat_id && isoCountry(billing.billing_country ?? billing.country) === evidence.country;
  const tax = vatOnCampaign({ country: evidence.country, hasVatId });
  return { netMinor, vatMinor: vatAmountMinor(netMinor, tax.rateBps), vatRateBps: tax.rateBps, treatment: tax.treatment, country: evidence.country, evidence };
}

/**
 * Called by the route that publishes a campaign, inside its transaction.
 *
 * With a payment provider the campaign is held back as 'unpaid': creators do not see it and no
 * budget is reserved. Without one (payments switched off, as in most of the tests) the campaign
 * opens at once and the reservation is written with it.
 */
export async function startCampaign(
  client: Client,
  deps: Deps,
  request: FastifyRequest,
  campaign: CampaignRow,
  biddingSeconds: number | null,
): Promise<CampaignRow> {
  const billing = await payments.getBilling(client, campaign.advertiser_id);
  if (!billing) throw notFound('Advertiser');
  const quote = await quoteFor(request, deps, billing, campaign.budget_minor);

  if (!deps.payments) {
    await payments.insertPayment(client, {
      campaignId: campaign.id,
      advertiserId: campaign.advertiser_id,
      provider: 'none',
      currency: campaign.currency,
      // No provider, nobody to ask: a conflict of signals cannot be resolved here, so the profile stands.
      quote: { ...quote, evidence: { ...quote.evidence, confidence: quote.evidence.confidence === 'conflict' ? 'profile_only' : quote.evidence.confidence } },
      paid: true,
    });
    await enqueue(
      client,
      campaign.id,
      'reserve',
      reserveTransaction({ id: campaign.id, advertiserId: campaign.advertiser_id, currency: campaign.currency, budgetMinor: campaign.budget_minor }),
    );
    await publish(client, { type: 'campaign.created', campaignId: campaign.id });
    return campaign;
  }

  await payments.markUnpaid(client, campaign.id, biddingSeconds);
  await payments.insertPayment(client, {
    campaignId: campaign.id,
    advertiserId: campaign.advertiser_id,
    provider: deps.payments.name,
    currency: campaign.currency,
    quote,
    paid: false,
  });
  return { ...campaign, status: 'unpaid' as CampaignRow['status'] };
}

/**
 * Makes sure the provider has an intent for the payment's current total. Nothing is created while
 * the tax country is in question: the amount is not final until the brand has confirmed it.
 * A provider that cannot be reached is not an error here; the checkout page asks again.
 */
export async function ensureIntent(deps: Deps, payment: PaymentRow): Promise<PaymentRow> {
  if (!deps.payments || payment.status === 'succeeded' || payment.tax_evidence.confidence === 'conflict') return payment;
  try {
    if (!payment.provider_ref) {
      const intent = await deps.payments.createIntent({
        amountMinor: payment.total_minor,
        currency: payment.currency,
        metadata: { campaignId: payment.campaign_id, advertiserId: payment.advertiser_id },
        idempotencyKey: `campaign:${payment.campaign_id}`,
      });
      const attached = await payments.attachIntent(deps.pool, payment.id, intent);
      if (intent.amountMinor !== attached.total_minor) await deps.payments.updateIntent(intent.id, attached.total_minor);
      return attached;
    }
    const intent = await deps.payments.retrieveIntent(payment.provider_ref);
    const open = intent.status !== 'succeeded' && intent.status !== 'requires_action';
    if (open && intent.amountMinor !== payment.total_minor) await deps.payments.updateIntent(intent.id, payment.total_minor);
    return payment;
  } catch (error) {
    if (error instanceof PaymentProviderError) return payment;
    throw error;
  }
}

/**
 * Applies what the provider says about an intent. This is the one place a payment changes state,
 * whether the news comes from a webhook, from the brand's page asking again, or from the demo
 * shortcut. It can run any number of times for the same state.
 */
export async function applyIntent(deps: Deps, intent: PaymentIntent): Promise<PaymentRow | null> {
  const result = await withTransaction(deps.pool, async (client) => {
    const payment = await payments.lockPaymentByRef(client, intent.id);
    if (!payment) return null;
    // Paid is final. A late "failed" for an earlier try must not undo it.
    if (payment.status === 'succeeded') return { payment, opened: false };
    if (intent.status === 'succeeded' && intent.amountMinor !== payment.total_minor) {
      throw new ApiError(409, 'amount_mismatch', 'The amount paid does not match the amount due.');
    }
    const updated = await payments.recordIntentState(client, payment.id, intent);
    if (intent.status === 'succeeded') {
      const [billing, campaign] = await Promise.all([payments.getBilling(client, updated.advertiser_id), store.getCampaign(client, updated.campaign_id)]);
      if (billing && campaign) await payments.freezeInvoice(client, updated.id, buildInvoice(updated, campaign.title, billing));
    }
    let opened = false;
    if (intent.status === 'succeeded') {
      opened = await payments.openPaidCampaign(client, payment.campaign_id);
      if (opened) {
        const campaign = await store.getCampaign(client, payment.campaign_id);
        if (campaign) {
          // The budget reservation is written with the change to 'open', so one cannot exist without the other.
          await enqueue(
            client,
            campaign.id,
            'reserve',
            reserveTransaction({ id: campaign.id, advertiserId: campaign.advertiser_id, currency: campaign.currency, budgetMinor: campaign.budget_minor }),
          );
        }
        await publish(client, { type: 'campaign.created', campaignId: payment.campaign_id });
      }
    }
    return { payment: updated, opened };
  });
  if (!result) return null;

  if (result.opened) {
    // Book it now if the ledger is reachable. If not, the worker sends it on its next run.
    void dispatchOutbox(deps.pool, deps.ledger, 5)
      .then((dispatched) => Promise.all(dispatched.campaignIds.map((campaignId) => publish(deps.pool, { type: 'campaign.funded', campaignId }))))
      .catch(() => undefined);
  } else {
    await publish(deps.pool, { type: 'campaign.funded', campaignId: result.payment.campaign_id }).catch(() => undefined);
  }
  return result.payment;
}

function countryChoices(evidence: LocationEvidence): { country: string; name: string; source: string }[] {
  if (evidence.confidence !== 'conflict') return [];
  return evidence.signals
    .filter((signal) => signal.country && (signal.source === 'profile' || signal.source === 'ip'))
    .map((signal) => ({ country: signal.country as string, name: countryName(signal.country as string), source: signal.source }));
}

/** The invoice for a paid campaign: the buyer as taxed, which may differ from today's billing details. */
function buildInvoice(payment: PaymentRow, title: string, billing: payments.BillingRow): payments.Invoice {
  const billedIn = isoCountry(billing.billing_country ?? billing.country);
  const hasVatId = !!billing.vat_id && billedIn === payment.tax_country;
  const tax = vatOnCampaign({ country: payment.tax_country, hasVatId });
  const confirmed = billedIn === payment.tax_country ? '' : ` The billing country was confirmed at checkout as ${countryName(payment.tax_country)}.`;
  return {
    number: `BB-${(payment.paid_at ?? new Date()).getUTCFullYear()}-${payment.id.slice(0, 8).toUpperCase()}`,
    issuedAt: (payment.paid_at ?? new Date()).toISOString(),
    seller: SELLER,
    buyer: { name: billing.company_name ?? billing.name, country: countryName(payment.tax_country), vatId: hasVatId ? billing.vat_id : null },
    lines: [
      { label: `Campaign budget: ${title}`, amountMinor: payment.net_minor },
      { label: tax.label, amountMinor: payment.vat_minor },
    ],
    totalMinor: payment.total_minor,
    note: tax.explanation + confirmed,
  };
}

async function paymentView(deps: Deps, payment: PaymentRow, campaign: { title: string }, billing: payments.BillingRow) {
  const hasVatId = !!billing.vat_id && isoCountry(billing.billing_country ?? billing.country) === payment.tax_country;
  const tax = vatOnCampaign({ country: payment.tax_country, hasVatId });
  const refund = await payments.getRefund(deps.pool, payment.id);
  const paid = payment.status === 'succeeded';
  return {
    campaignId: payment.campaign_id,
    status: payment.status,
    provider: payment.provider,
    providerRef: payment.provider_ref,
    currency: payment.currency,
    netMinor: payment.net_minor,
    vatMinor: payment.vat_minor,
    totalMinor: payment.total_minor,
    vatRateBps: payment.vat_rate_bps,
    tax: { treatment: payment.tax_treatment, country: payment.tax_country, countryName: countryName(payment.tax_country), label: tax.label, explanation: tax.explanation },
    evidence: payment.tax_evidence,
    needsConfirmation: !paid && payment.tax_evidence.confidence === 'conflict',
    countryChoices: paid ? [] : countryChoices(payment.tax_evidence),
    /** What the browser needs to pay at the provider. Gone once the payment is made. */
    intent: !paid && payment.provider_ref && payment.client_secret ? { id: payment.provider_ref, clientSecret: payment.client_secret } : null,
    card: payment.card_last4 ? { brand: payment.card_brand ?? 'card', last4: payment.card_last4 } : null,
    failure: payment.status === 'failed' ? { code: payment.failure_code ?? 'failed', message: payment.failure_message ?? 'The payment did not go through.' } : null,
    demoSkipped: payment.demo_skipped,
    paidAt: payment.paid_at,
    refund: refund
      ? { netMinor: refund.net_minor, vatMinor: refund.vat_minor, status: refund.status, providerRef: refund.provider_ref, note: refund.note, createdAt: refund.created_at }
      : null,
    invoice: paid ? (payment.invoice ?? buildInvoice(payment, campaign.title, billing)) : null,
  };
}

function billingView(row: payments.BillingRow) {
  const country = row.billing_country ?? row.country;
  const tax = vatOnCampaign({ country, hasVatId: !!row.vat_id });
  return {
    billingCountry: country,
    vatId: row.vat_id,
    companyName: row.company_name,
    vatIdExample: vatIdExample(country),
    /** What these details mean for the next invoice, before any location check. */
    tax: { rateBps: tax.rateBps, treatment: tax.treatment, label: tax.label, explanation: tax.explanation },
  };
}

function creatorTaxView(row: payments.CreatorTaxRow, evidence: LocationEvidence | null) {
  const country = row.tax_country ?? row.audience_country;
  const tax = vatOnPayout({ country, vatRegistered: row.vat_registered });
  return {
    taxCountry: country,
    /** False until the creator has saved these details once. */
    confirmed: row.tax_country !== null,
    vatRegistered: row.vat_registered,
    /** What the creator would add on a self-billing invoice for a payout. Indicative. */
    payoutTax: { rateBps: tax.rateBps, treatment: tax.treatment, label: tax.label, explanation: tax.explanation },
    buyerCountry: PLATFORM_COUNTRY,
    evidence,
  };
}

export function registerPaymentRoutes(fastify: FastifyInstance, deps: Deps): void {
  if (deps.payments) {
    fastify.log.warn(
      deps.payments.name === 'paysim'
        ? 'PAYMENTS ARE SIMULATED: the provider is apps/paysim, a stand-in that charges no card. Replace it with a real PaymentProvider for production.'
        : `Payments go through "${deps.payments.name}".`,
    );
    if (deps.demoAccess) {
      fastify.log.warn('DEMO BYPASS ON: the checkout offers "Skip payment (demo)", and a tester may simulate an IP country for the tax check. Set DEMO_ACCESS=false to remove both.');
    }
  } else {
    fastify.log.warn('PAYMENTS ARE OFF: no payment provider is configured, so a published campaign opens at once without being paid.');
  }

  fastify.get('/api/payments/config', async () => ({
    provider: deps.payments?.name ?? null,
    simulated: deps.payments ? deps.payments.name === 'paysim' : true,
    /** Where the browser reaches the provider. The web server forwards this path to it. */
    providerUrl: '/psp',
    demoAccess: deps.demoAccess === true,
    testCards: TEST_CARDS,
    countries: MARKETS.map((code) => ({ code, name: countryName(code) })),
  }));

  /* Billing details of a brand */

  fastify.get('/api/advertisers/:id/billing', async (request) => {
    const row = await payments.getBilling(deps.pool, idParam.parse(request.params).id);
    if (!row) throw notFound('Advertiser');
    return billingView(row);
  });

  fastify.put('/api/advertisers/:id/billing', async (request) => {
    const { id } = idParam.parse(request.params);
    const input = billingInput.parse(request.body);
    const vatId = input.vatId ? normalizeVatId(input.vatId) : null;
    if (vatId && !isValidVatIdFormat(input.billingCountry, vatId)) {
      const example = vatIdExample(input.billingCountry);
      throw new ApiError(400, 'invalid_request', 'Some fields are missing or not valid.', [
        {
          field: 'vatId',
          message: example
            ? `This does not look like a VAT id from ${countryName(input.billingCountry)}. It should look like ${example}.`
            : `Businesses in ${countryName(input.billingCountry)} have no VAT id. Leave this empty.`,
        },
      ]);
    }
    // Invoices already issued keep the details they were issued with.
    const before = await payments.getBilling(deps.pool, id);
    if (before) {
      for (const paid of await payments.paymentsWithoutInvoice(deps.pool, id)) await payments.freezeInvoice(deps.pool, paid.id, buildInvoice(paid, paid.title, before));
    }
    const row = await payments.updateBilling(deps.pool, id, { billingCountry: input.billingCountry, vatId, companyName: input.companyName || null });
    if (!row) throw notFound('Advertiser');
    return billingView(row);
  });

  /* Tax details of a creator */

  fastify.get('/api/creators/:id/tax', async (request) => {
    const row = await payments.getCreatorTax(deps.pool, idParam.parse(request.params).id);
    if (!row) throw notFound('Creator');
    return creatorTaxView(row, null);
  });

  /**
   * Saving where a creator is taxed runs the same location check as a brand's checkout. When the
   * network names another country, the save is refused until the creator says which one is right.
   */
  fastify.put('/api/creators/:id/tax', async (request) => {
    const { id } = idParam.parse(request.params);
    const input = creatorTaxInput.parse(request.body);
    const evidence = await evidenceFor(request, deps, input.taxCountry, input);
    if (evidence.confidence === 'conflict') {
      throw conflict('location_conflict', 'Your connection is in another country than the one you chose. Please confirm which one applies.', {
        evidence,
        countryChoices: countryChoices(evidence),
      });
    }
    // A confirmed network country is only kept when it is one the marketplace serves.
    const chosen = MARKETS.find((code) => isoCountry(code) === evidence.country);
    if (!chosen) throw invalid('country_not_supported', `Payouts to ${countryName(evidence.country)} are not supported yet.`);
    const row = await payments.updateCreatorTax(deps.pool, id, chosen, input.vatRegistered);
    if (!row) throw notFound('Creator');
    return creatorTaxView(row, evidence);
  });

  /* The payment of one campaign */

  async function load(request: FastifyRequest) {
    const { id, campaignId } = advertiserCampaignParams.parse(request.params);
    const campaign = await store.getCampaign(deps.pool, campaignId);
    if (!campaign || campaign.advertiser_id !== id) throw notFound('Campaign');
    const [payment, billing] = await Promise.all([payments.getPayment(deps.pool, campaignId), payments.getBilling(deps.pool, id)]);
    if (!payment || !billing) throw notFound('Payment');
    return { campaign, payment, billing };
  }

  /**
   * The payment as it stands. While it is not final, the provider is asked as well: if a webhook
   * was lost, the brand's own page brings the state up to date.
   */
  fastify.get('/api/advertisers/:id/campaigns/:campaignId/payment', async (request) => {
    const { campaign, payment, billing } = await load(request);
    let current = payment;
    if (deps.payments && payment.status !== 'succeeded' && payment.provider_ref && payment.provider === deps.payments.name) {
      const intent = await deps.payments.retrieveIntent(payment.provider_ref).catch(() => null);
      if (intent && intent.status !== payment.status) current = (await applyIntent(deps, intent)) ?? payment;
    }
    return paymentView(deps, current, campaign, billing);
  });

  /**
   * Works the tax out again with what the browser knows (device details, and the brand's answer
   * when asked which country applies), and makes sure the provider's intent has the right total.
   */
  fastify.post('/api/advertisers/:id/campaigns/:campaignId/payment/quote', async (request) => {
    const { campaign, payment, billing } = await load(request);
    if (payment.status === 'succeeded') return paymentView(deps, payment, campaign, billing);
    // While the bank is being asked, or once it has said yes, the amount is fixed.
    if (deps.payments && payment.provider_ref) {
      const intent = await deps.payments.retrieveIntent(payment.provider_ref).catch(() => null);
      if (intent && (intent.status === 'requires_action' || intent.status === 'succeeded')) {
        const current = intent.status === payment.status ? payment : ((await applyIntent(deps, intent)) ?? payment);
        return paymentView(deps, current, campaign, billing);
      }
    }
    const input = locationInput.parse(request.body ?? {});
    const previous = payment.tax_evidence;
    const confirmedBefore = previous.confirmedCountry ?? null;
    const quote = await quoteFor(request, deps, billing, payment.net_minor, { ...input, confirmedCountry: input.confirmedCountry ?? confirmedBefore ?? undefined });
    // Coming back to the page (for example from the bank) must not undo an answer the brand gave:
    // without a new network signal, and with the same billing country, the confirmed quote stands.
    const signal = (evidence: LocationEvidence, source: string) => evidence.signals.find((s) => s.source === source)?.country ?? null;
    if (confirmedBefore && !signal(quote.evidence, 'ip') && signal(quote.evidence, 'profile') === signal(previous, 'profile')) {
      return paymentView(deps, await ensureIntent(deps, payment), campaign, billing);
    }
    const updated = await payments.updatePaymentQuote(deps.pool, payment.id, quote);
    return paymentView(deps, await ensureIntent(deps, updated), campaign, billing);
  });

  /**
   * DEMO BYPASS: completes the payment without a card.
   *
   * Why it exists: someone evaluating the product should be able to publish a campaign without
   * typing a card number. How it works: the simulated provider marks the intent as paid and sends
   * the same signed webhook as for a card payment, so everything after this line is the real path.
   * It answers 404 when DEMO_ACCESS is not "true", and a real provider has no such call at all.
   */
  fastify.post('/api/advertisers/:id/campaigns/:campaignId/payment/skip', async (request) => {
    if (!deps.demoAccess || !deps.payments?.completeForDemo) throw notFound('This shortcut');
    const { campaign, payment, billing } = await load(request);
    if (payment.status === 'succeeded') return paymentView(deps, payment, campaign, billing);
    if (payment.tax_evidence.confidence === 'conflict') throw conflict('location_conflict', 'Confirm the billing country first.');
    const ready = await ensureIntent(deps, payment);
    if (!ready.provider_ref) throw new ApiError(503, 'provider_unreachable', 'The payment provider could not be reached. Try again in a moment.');
    request.log.warn({ campaignId: campaign.id }, 'DEMO BYPASS USED: payment completed without a card');
    const intent = await deps.payments.completeForDemo(ready.provider_ref);
    // The webhook does the same a moment later. Applying it here too means the page does not have to wait.
    const applied = await applyIntent(deps, intent);
    return paymentView(deps, applied ?? ready, campaign, billing);
  });

  /**
   * The provider's side of the conversation. The body is read as text, because the signature is
   * over the exact bytes that were sent. The answer is 200 for anything that was understood, even
   * a repeat, so the provider stops retrying.
   */
  void fastify.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => done(null, body));
    scope.post('/api/webhooks/payments', async (request, reply) => {
      if (!deps.payments) throw notFound('Webhook');
      const signature = request.headers['paysim-signature'];
      const event = deps.payments.readWebhook(String(request.body ?? ''), Array.isArray(signature) ? signature[0] : signature);
      if (!event) return reply.status(400).send({ error: { code: 'bad_signature', message: 'The signature of this message is not valid.' } });

      // Applying is safe to repeat, so it comes first: an event is only marked as seen once its
      // effect is in the database. A repeat finds nothing left to do.
      await applyIntent(deps, event.intent);
      const fresh = await withTransaction(deps.pool, (client) => payments.rememberEvent(client, event.eventId, event.type));
      return { received: true, duplicate: !fresh };
    });
  });
}
