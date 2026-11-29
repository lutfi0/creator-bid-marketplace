import { describe, expect, it } from 'vitest';
import {
  assessLocation,
  deviceCountry,
  isValidVatIdFormat,
  normalizeVatId,
  vatAmountMinor,
  vatForSupply,
  vatOnCampaign,
  vatOnPayout,
} from '../src/tax';

describe('VAT on a campaign', () => {
  it('charges German VAT to a German brand, with or without a VAT id', () => {
    expect(vatOnCampaign({ country: 'DE', hasVatId: true })).toMatchObject({ rateBps: 1900, treatment: 'domestic' });
    expect(vatOnCampaign({ country: 'DE', hasVatId: false })).toMatchObject({ rateBps: 1900, treatment: 'domestic' });
  });

  it('uses reverse charge for an EU brand with a VAT id', () => {
    const result = vatOnCampaign({ country: 'FR', hasVatId: true });
    expect(result).toMatchObject({ rateBps: 0, treatment: 'eu_reverse_charge' });
    expect(result.explanation).toContain('France');
  });

  it('charges German VAT to an EU brand without a VAT id', () => {
    expect(vatOnCampaign({ country: 'FR', hasVatId: false })).toMatchObject({ rateBps: 1900, treatment: 'domestic' });
  });

  it('charges nothing outside the EU, and reads UK as GB', () => {
    expect(vatOnCampaign({ country: 'UK', hasVatId: false })).toMatchObject({ rateBps: 0, treatment: 'outside_scope' });
    expect(vatOnCampaign({ country: 'US', hasVatId: false })).toMatchObject({ rateBps: 0, treatment: 'outside_scope' });
  });

  it('rounds to the minor unit and never produces a fraction', () => {
    expect(vatAmountMinor(500_000, 1900)).toBe(95_000);
    expect(vatAmountMinor(333, 1900)).toBe(63);
    expect(vatAmountMinor(1, 1900)).toBe(0);
    expect(vatAmountMinor(100_000, 0)).toBe(0);
  });
});

describe('VAT on a payout', () => {
  it('adds nothing for a creator who is not VAT registered', () => {
    expect(vatOnPayout({ country: 'DE', vatRegistered: false })).toMatchObject({ rateBps: 0, treatment: 'not_registered' });
  });

  it('adds German VAT for a registered German creator', () => {
    expect(vatOnPayout({ country: 'DE', vatRegistered: true })).toMatchObject({ rateBps: 1900, treatment: 'domestic' });
  });

  it('uses reverse charge for a registered creator elsewhere in the EU', () => {
    expect(vatOnPayout({ country: 'FR', vatRegistered: true })).toMatchObject({ rateBps: 0, treatment: 'eu_reverse_charge' });
  });

  it('adds nothing for a creator outside the EU', () => {
    expect(vatOnPayout({ country: 'US', vatRegistered: true })).toMatchObject({ rateBps: 0, treatment: 'outside_scope' });
    expect(vatOnPayout({ country: 'UK', vatRegistered: true })).toMatchObject({ rateBps: 0, treatment: 'outside_scope' });
  });

  it('treats any pair of sellers and buyers by the same rules', () => {
    expect(vatForSupply({ country: 'FR', vatRegistered: true }, { country: 'FR', vatRegistered: false })).toMatchObject({ rateBps: 2000 });
  });
});

describe('VAT id format', () => {
  it('accepts the usual ways of writing one', () => {
    expect(normalizeVatId('de 123.456-789')).toBe('DE123456789');
    expect(isValidVatIdFormat('DE', 'DE 123 456 789')).toBe(true);
    expect(isValidVatIdFormat('FR', 'FR12 345678901')).toBe(true);
    expect(isValidVatIdFormat('UK', 'GB123456789')).toBe(true);
  });

  it('refuses the wrong country, the wrong length and countries without VAT ids', () => {
    expect(isValidVatIdFormat('DE', 'FR12345678901')).toBe(false);
    expect(isValidVatIdFormat('DE', 'DE12345')).toBe(false);
    expect(isValidVatIdFormat('US', '12-3456789')).toBe(false);
  });
});

describe('location evidence', () => {
  const device = { timeZone: 'Europe/Berlin', locale: 'de-DE' };

  it('is confirmed when the network agrees with the profile', () => {
    const evidence = assessLocation({ profileCountry: 'DE', ipCountry: 'DE', device });
    expect(evidence).toMatchObject({ country: 'DE', confidence: 'confirmed' });
    expect(evidence.signals.map((signal) => signal.country)).toEqual(['DE', 'DE', 'DE']);
  });

  it('rests on the profile when the network location is unknown, whatever the device says', () => {
    expect(assessLocation({ profileCountry: 'US', ipCountry: null, device })).toMatchObject({ country: 'US', confidence: 'profile_only' });
  });

  it('is a conflict when the network names another country, until the customer confirms one', () => {
    expect(assessLocation({ profileCountry: 'DE', ipCountry: 'FR', device })).toMatchObject({ country: 'DE', confidence: 'conflict' });
    expect(assessLocation({ profileCountry: 'DE', ipCountry: 'FR', device, confirmedCountry: 'FR' })).toMatchObject({
      country: 'FR',
      confidence: 'confirmed',
      confirmedCountry: 'FR',
    });
    expect(assessLocation({ profileCountry: 'DE', ipCountry: 'FR', confirmedCountry: 'DE' })).toMatchObject({ country: 'DE', confidence: 'confirmed' });
  });

  it('ignores a confirmation that is neither of the two countries', () => {
    expect(assessLocation({ profileCountry: 'DE', ipCountry: 'FR', confirmedCountry: 'US' })).toMatchObject({ confidence: 'conflict' });
  });

  it('reads UK and GB as the same place', () => {
    expect(assessLocation({ profileCountry: 'UK', ipCountry: 'GB' })).toMatchObject({ country: 'GB', confidence: 'confirmed' });
  });

  it('only names the United States from an American zone when the locale agrees', () => {
    expect(deviceCountry({ timeZone: 'America/New_York', locale: 'en-US' })).toBe('US');
    expect(deviceCountry({ timeZone: 'America/Toronto', locale: 'en-CA' })).toBeNull();
    expect(deviceCountry({ timeZone: 'Asia/Tokyo', locale: 'ja-JP' })).toBeNull();
  });
});
