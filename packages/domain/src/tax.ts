/**
 * VAT on what the marketplace sells and buys, and the evidence for where a customer is.
 *
 * Assumptions, stated because every one of them would be a question for a tax adviser:
 *
 * - BidBrief is established in Germany and registered for VAT there.
 * - Everyone who pays or is paid here acts as a business. A brand without a VAT id is still
 *   charged German VAT, as a customer whose business status is not proven.
 * - Only the cases below exist. No one-stop-shop, no US sales tax, no withholding.
 * - This is a calculation for a demo. It is not tax advice and has not been reviewed by anyone
 *   who gives it.
 */

/** Where the marketplace itself is established. */
export const PLATFORM_COUNTRY = 'DE';

/**
 * Standard VAT rates in basis points, by ISO country code.
 * Source: European Commission, "VAT rates applied in the Member States of the European Union"
 * (taxation-customs.ec.europa.eu), and gov.uk "VAT rates" for the United Kingdom. Standard rates
 * only; they are what applies to advertising and creative services.
 */
export const VAT_RATE_BPS: Readonly<Record<string, number>> = {
  AT: 2000,
  BE: 2100,
  DE: 1900,
  DK: 2500,
  ES: 2100,
  FR: 2000,
  IE: 2300,
  IT: 2200,
  NL: 2100,
  PL: 2300,
  SE: 2500,
  GB: 2000,
};

/** Member states of the EU VAT area that this module knows a rate for. */
const EU_COUNTRIES = new Set(['AT', 'BE', 'DE', 'DK', 'ES', 'FR', 'IE', 'IT', 'NL', 'PL', 'SE']);

export type TaxTreatment = 'domestic' | 'eu_reverse_charge' | 'outside_scope' | 'not_registered';

export interface TaxResult {
  rateBps: number;
  treatment: TaxTreatment;
  /** The line as it appears on an invoice, for example "VAT 19% (Germany)". */
  label: string;
  /** One or two sentences that say why, for the person who pays. */
  explanation: string;
}

export interface TaxParty {
  /** ISO code. The marketplace's own "UK" is accepted and read as GB. */
  country: string;
  /** For a seller: whether they charge VAT at all. For a buyer: whether a VAT id is on file. */
  vatRegistered: boolean;
}

const COUNTRY_NAME: Record<string, string> = {
  AT: 'Austria',
  BE: 'Belgium',
  DE: 'Germany',
  DK: 'Denmark',
  ES: 'Spain',
  FR: 'France',
  GB: 'the United Kingdom',
  IE: 'Ireland',
  IT: 'Italy',
  NL: 'the Netherlands',
  PL: 'Poland',
  SE: 'Sweden',
  US: 'the United States',
};

/** The marketplace says UK, the standard says GB. Everything in here uses the standard. */
export function isoCountry(country: string): string {
  const code = country.trim().toUpperCase();
  return code === 'UK' ? 'GB' : code;
}

export function countryName(country: string): string {
  const code = isoCountry(country);
  return COUNTRY_NAME[code] ?? code;
}

export function isEuCountry(country: string): boolean {
  return EU_COUNTRIES.has(isoCountry(country));
}

/** VAT on a service one business sells to another. */
export function vatForSupply(seller: TaxParty, buyer: TaxParty): TaxResult {
  const from = isoCountry(seller.country);
  const to = isoCountry(buyer.country);

  if (!seller.vatRegistered) {
    return {
      rateBps: 0,
      treatment: 'not_registered',
      label: 'No VAT (seller not VAT registered)',
      explanation: 'The seller is a small business that is not registered for VAT, so no VAT is added to the invoice.',
    };
  }

  if (!EU_COUNTRIES.has(from)) {
    return {
      rateBps: 0,
      treatment: 'outside_scope',
      label: 'No VAT (supplier outside the EU)',
      explanation: `The seller is in ${countryName(from)}, outside the EU VAT area. No VAT is added; the buyer accounts for any tax due in ${countryName(to)}.`,
    };
  }

  const sellerRate = VAT_RATE_BPS[from] ?? 0;
  const sellerPercent = formatRate(sellerRate);

  if (from === to) {
    return {
      rateBps: sellerRate,
      treatment: 'domestic',
      label: `VAT ${sellerPercent} (${countryName(from)})`,
      explanation: `Seller and buyer are both in ${countryName(from)}, so the local rate of ${sellerPercent} applies.`,
    };
  }

  if (EU_COUNTRIES.has(to)) {
    if (buyer.vatRegistered) {
      return {
        rateBps: 0,
        treatment: 'eu_reverse_charge',
        label: 'VAT 0% (reverse charge)',
        explanation: `The buyer is a business in ${countryName(to)} with a VAT id. The buyer accounts for the VAT there (reverse charge), so none is charged on this invoice.`,
      };
    }
    return {
      rateBps: sellerRate,
      treatment: 'domestic',
      label: `VAT ${sellerPercent} (${countryName(from)})`,
      explanation: `No VAT id is on file for the buyer in ${countryName(to)}, so the sale is treated like one inside ${countryName(from)} and ${sellerPercent} is charged. Adding a VAT id changes this to reverse charge.`,
    };
  }

  return {
    rateBps: 0,
    treatment: 'outside_scope',
    label: 'No VAT (outside the EU)',
    explanation: `The buyer is in ${countryName(to)}, outside the EU VAT area. No VAT is charged here; the buyer accounts for any local tax.`,
  };
}

/** What the marketplace adds when it charges a brand for a campaign. */
export function vatOnCampaign(buyer: { country: string; hasVatId: boolean }): TaxResult {
  return vatForSupply({ country: PLATFORM_COUNTRY, vatRegistered: true }, { country: buyer.country, vatRegistered: buyer.hasVatId });
}

/** What a creator would add on the invoice for a payout: the creator sells, the marketplace buys. */
export function vatOnPayout(creator: { country: string; vatRegistered: boolean }): TaxResult {
  return vatForSupply({ country: creator.country, vatRegistered: creator.vatRegistered }, { country: PLATFORM_COUNTRY, vatRegistered: true });
}

/** VAT on a net amount in minor units, rounded half up to the minor unit. */
export function vatAmountMinor(netMinor: number, rateBps: number): number {
  return Math.floor((netMinor * rateBps + 5000) / 10_000);
}

function formatRate(rateBps: number): string {
  return `${(rateBps / 100).toFixed(rateBps % 100 === 0 ? 0 : 1)}%`;
}

/* VAT ids */

/** The shape of a VAT id by country. Shape only: whether the number exists is not checked. */
const VAT_ID_FORMAT: Record<string, RegExp> = {
  AT: /^ATU\d{8}$/,
  BE: /^BE[01]\d{9}$/,
  DE: /^DE\d{9}$/,
  DK: /^DK\d{8}$/,
  ES: /^ES[A-Z0-9]\d{7}[A-Z0-9]$/,
  FR: /^FR[A-HJ-NP-Z0-9]{2}\d{9}$/,
  GB: /^GB(\d{9}|\d{12})$/,
  IE: /^IE\d{7}[A-Z]{1,2}$/,
  IT: /^IT\d{11}$/,
  NL: /^NL\d{9}B\d{2}$/,
  PL: /^PL\d{10}$/,
  SE: /^SE\d{12}$/,
};

/** Upper case, without spaces, dots or dashes. */
export function normalizeVatId(value: string): string {
  return value.toUpperCase().replace(/[\s.-]/g, '');
}

/**
 * Whether a VAT id has the right shape for a country. Countries without VAT ids here (the
 * United States) accept none.
 */
export function isValidVatIdFormat(country: string, value: string): boolean {
  const format = VAT_ID_FORMAT[isoCountry(country)];
  return !!format && format.test(normalizeVatId(value));
}

export function vatIdExample(country: string): string | null {
  const examples: Record<string, string> = { DE: 'DE123456789', FR: 'FR12345678901', GB: 'GB123456789' };
  return examples[isoCountry(country)] ?? null;
}

/* Where the customer is */

export type LocationSource = 'profile' | 'ip' | 'device';

export interface LocationSignal {
  source: LocationSource;
  /** ISO code, or null when the signal says nothing. */
  country: string | null;
  /** What the signal is, in words. */
  detail: string;
}

export interface LocationEvidence {
  /** The country the tax is worked out for. */
  country: string;
  /**
   * confirmed     the network location agrees with the profile
   * profile_only  nothing but the profile is known for certain
   * conflict      the network location says another country: the customer has to confirm
   */
  confidence: 'confirmed' | 'profile_only' | 'conflict';
  signals: LocationSignal[];
  /** Set when the customer was asked and chose. */
  confirmedCountry: string | null;
}

/** The country a time zone lies in, for the zones a customer of this marketplace is likely in. */
const TIME_ZONE_COUNTRY: Record<string, string> = {
  'Europe/Berlin': 'DE',
  'Europe/Busingen': 'DE',
  'Europe/Paris': 'FR',
  'Europe/London': 'GB',
  'Europe/Vienna': 'AT',
  'Europe/Brussels': 'BE',
  'Europe/Copenhagen': 'DK',
  'Europe/Madrid': 'ES',
  'Europe/Dublin': 'IE',
  'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL',
  'Europe/Warsaw': 'PL',
  'Europe/Stockholm': 'SE',
};

/** A country from what the browser reports. A weak signal: a time zone is a setting, not a place. */
export function deviceCountry(device: { timeZone?: string | null; locale?: string | null }): string | null {
  const zone = device.timeZone ?? '';
  if (TIME_ZONE_COUNTRY[zone]) return TIME_ZONE_COUNTRY[zone];
  if (zone.startsWith('America/') || zone.startsWith('US/') || zone === 'Pacific/Honolulu') {
    // Most American zones are shared with Canada and Latin America. Only the locale can tell.
    return /[-_]US$/i.test(device.locale ?? '') ? 'US' : null;
  }
  return null;
}

/**
 * Cross-checks where a customer says they are with where their connection and device say.
 *
 * The profile is the claim. The network location is the strong check: when it names another
 * country, the customer has to confirm which one is right. The device is a weak check: it is
 * recorded, and it can support the profile, but a laptop set to another time zone is not enough
 * to question it.
 */
export function assessLocation(input: {
  profileCountry: string;
  /** From the network, or null when it cannot be known (a local address, no trusted header). */
  ipCountry: string | null;
  ipDetail?: string;
  device?: { timeZone?: string | null; locale?: string | null };
  /** The customer's answer when asked. Must be the profile's or the network's country. */
  confirmedCountry?: string | null;
}): LocationEvidence {
  const profile = isoCountry(input.profileCountry);
  const ip = input.ipCountry ? isoCountry(input.ipCountry) : null;
  const device = input.device ? deviceCountry(input.device) : null;

  const signals: LocationSignal[] = [
    { source: 'profile', country: profile, detail: 'Billing country in the profile' },
    { source: 'ip', country: ip, detail: input.ipDetail ?? (ip ? 'Network location of this request' : 'Network location not available') },
    {
      source: 'device',
      country: device,
      detail: input.device?.timeZone
        ? `Device time zone ${input.device.timeZone}${input.device.locale ? `, language ${input.device.locale}` : ''}`
        : 'No device details sent',
    },
  ];

  if (!ip) return { country: profile, confidence: 'profile_only', signals, confirmedCountry: null };
  if (ip === profile) return { country: profile, confidence: 'confirmed', signals, confirmedCountry: null };

  const confirmed = input.confirmedCountry ? isoCountry(input.confirmedCountry) : null;
  if (confirmed === profile || confirmed === ip) {
    return { country: confirmed, confidence: 'confirmed', signals, confirmedCountry: confirmed };
  }
  return { country: profile, confidence: 'conflict', signals, confirmedCountry: null };
}
