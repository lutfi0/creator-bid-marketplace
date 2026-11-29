import { assessLocation, vatAmountMinor, vatOnCampaign } from '@bidbrief/domain';
import type { Client } from '@bidbrief/infra';

/**
 * Billing details for the seeded brands and a payment for every seeded campaign.
 *
 * Seeded campaigns are history: they are created as already paid, with provider 'seed', because
 * no provider ever saw them. Tax is worked out by the same module as a live checkout. Campaigns
 * that closed with budget left get the matching refund row; ones that close later are refunded by
 * the worker, which records a 'seed' payment's refund without calling a provider.
 */

/** VAT ids are invented and only have the right shape. Brands not listed have none. */
const VAT_IDS: Record<string, string> = {
  'Luma Beauty': 'DE811234567',
  'Nova Records': 'DE812345678',
  Finly: 'DE813456789',
  'Hafen Kaffee': 'DE814567890',
  'Pixelforge Games': 'DE815678901',
  'Maison Colette': 'FR40123456789',
  'Northwind Audio': 'GB123456789',
};

const LEGAL_FORM: Record<string, string> = { DE: 'GmbH', FR: 'SAS', UK: 'Ltd', US: 'Inc.' };

export async function seedPayments(client: Client): Promise<number> {
  const brands = await client.query<{ id: string; name: string; country: string }>('SELECT id, name, country FROM advertisers');
  for (const brand of brands.rows) {
    await client.query('UPDATE advertisers SET billing_country = country, vat_id = $2, company_name = $3 WHERE id = $1', [
      brand.id,
      VAT_IDS[brand.name] ?? null,
      `${brand.name} ${LEGAL_FORM[brand.country] ?? ''}`.trim(),
    ]);
  }
  // Creators are taxed where they live. A few larger ones are VAT registered.
  await client.query('UPDATE creators SET tax_country = audience_country, vat_registered = followers >= 200000');

  const campaigns = await client.query<{
    id: string;
    advertiser_id: string;
    currency: string;
    budget_minor: number;
    created_at: Date;
    status: string;
    refund_minor: number | null;
    closed_at: Date | null;
    country: string;
    vat_id: string | null;
  }>(
    `SELECT c.id, c.advertiser_id, c.currency, c.budget_minor, c.created_at, c.status, c.refund_minor, c.closed_at, a.country, a.vat_id
       FROM campaigns c JOIN advertisers a ON a.id = c.advertiser_id`,
  );

  for (const campaign of campaigns.rows) {
    const evidence = assessLocation({ profileCountry: campaign.country, ipCountry: null, ipDetail: 'Demo history: no request was made' });
    const tax = vatOnCampaign({ country: evidence.country, hasVatId: !!campaign.vat_id });
    const vatMinor = vatAmountMinor(campaign.budget_minor, tax.rateBps);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO payments (campaign_id, advertiser_id, provider, status, currency, net_minor, vat_minor, total_minor, vat_rate_bps,
                             tax_treatment, tax_country, tax_evidence, card_brand, card_last4, created_at, paid_at)
       VALUES ($1, $2, 'seed', 'succeeded', $3, $4, $5, $6, $7, $8, $9, $10, 'visa', '4242', $11, $11)
       RETURNING id`,
      [
        campaign.id,
        campaign.advertiser_id,
        campaign.currency,
        campaign.budget_minor,
        vatMinor,
        campaign.budget_minor + vatMinor,
        tax.rateBps,
        tax.treatment,
        evidence.country,
        JSON.stringify(evidence),
        campaign.created_at,
      ],
    );
    if (campaign.status === 'closed' && (campaign.refund_minor ?? 0) > 0) {
      await client.query(
        `INSERT INTO payment_refunds (payment_id, net_minor, vat_minor, status, note, created_at)
         VALUES ($1, $2, $3, 'succeeded', 'Demo history: recorded without a provider call.', $4)`,
        [rows[0]?.id, campaign.refund_minor, vatAmountMinor(campaign.refund_minor ?? 0, tax.rateBps), campaign.closed_at],
      );
    }
  }
  return campaigns.rows.length;
}
