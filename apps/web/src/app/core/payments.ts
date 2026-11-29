import type { Currency, Market } from '@bidbrief/domain';

/** Shapes of the payment, billing and tax answers. Dates arrive as ISO strings. */

export interface TaxLine {
  rateBps: number;
  treatment: 'domestic' | 'eu_reverse_charge' | 'outside_scope' | 'not_registered';
  label: string;
  explanation: string;
}

export interface LocationSignal {
  source: 'profile' | 'ip' | 'device';
  country: string | null;
  detail: string;
}

export interface LocationEvidence {
  country: string;
  confidence: 'confirmed' | 'profile_only' | 'conflict';
  signals: LocationSignal[];
  confirmedCountry: string | null;
}

export interface CountryChoice {
  country: string;
  name: string;
  source: 'profile' | 'ip';
}

export interface PaymentView {
  campaignId: string;
  status: 'requires_payment' | 'requires_action' | 'succeeded' | 'failed';
  provider: string;
  providerRef: string | null;
  currency: Currency;
  netMinor: number;
  vatMinor: number;
  totalMinor: number;
  vatRateBps: number;
  tax: { treatment: string; country: string; countryName: string; label: string; explanation: string };
  evidence: LocationEvidence;
  /** True while the brand has to say which country applies. Nothing can be paid until then. */
  needsConfirmation: boolean;
  countryChoices: CountryChoice[];
  /** What the browser needs to pay at the provider. Null once paid, or while the provider is unreachable. */
  intent: { id: string; clientSecret: string } | null;
  card: { brand: string; last4: string } | null;
  failure: { code: string; message: string } | null;
  demoSkipped: boolean;
  paidAt: string | null;
  refund: { netMinor: number; vatMinor: number; status: 'succeeded' | 'failed'; providerRef: string | null; note: string | null; createdAt: string } | null;
  invoice: {
    number: string;
    issuedAt: string;
    seller: { name: string; address: string; vatId: string };
    buyer: { name: string; country: string; vatId: string | null };
    lines: { label: string; amountMinor: number }[];
    totalMinor: number;
    note: string;
  } | null;
}

export interface PaymentsConfig {
  provider: string | null;
  simulated: boolean;
  /** Path the browser reaches the provider under. */
  providerUrl: string;
  demoAccess: boolean;
  testCards: { number: string; outcome: string }[];
  countries: { code: Market; name: string }[];
}

export interface LocationInput {
  device?: { timeZone: string | null; locale: string | null };
  simulateIpCountry?: string | null;
  confirmedCountry?: string | null;
}

export interface BillingView {
  billingCountry: Market;
  vatId: string | null;
  companyName: string | null;
  vatIdExample: string | null;
  tax: TaxLine;
}

export interface BillingInput {
  billingCountry: Market;
  vatId: string | null;
  companyName: string | null;
}

export interface CreatorTaxView {
  taxCountry: Market;
  confirmed: boolean;
  vatRegistered: boolean;
  payoutTax: TaxLine;
  buyerCountry: string;
  evidence: LocationEvidence | null;
}

/** What the provider answers when the browser sends it a card. */
export interface ProviderIntent {
  id: string;
  status: 'requires_payment_method' | 'requires_action' | 'succeeded';
  last_payment_error: { code: string; message: string } | null;
  next_action?: { type: 'redirect'; url: string };
}

/** What this browser can say about where it is. A weak signal, sent along as evidence. */
export function deviceSignals(): { timeZone: string | null; locale: string | null } {
  let timeZone: string | null = null;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    // Left as unknown.
  }
  return { timeZone, locale: typeof navigator === 'undefined' ? null : navigator.language };
}
