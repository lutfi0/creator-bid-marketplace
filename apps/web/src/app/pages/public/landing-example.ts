import { quote, type CampaignTerms, type CreatorProfile } from '@bidbrief/domain';

/**
 * The one example the first page plays with: a serum launch in Germany and six creators from the demo
 * data. The page puts these through the same functions the product uses, so what a visitor sees when
 * they move a slider is what the rules would really do.
 */
export const EXAMPLE_TERMS: CampaignTerms = {
  platform: 'tiktok',
  market: 'DE',
  genres: ['beauty'],
  minFollowers: 10_000,
  minEngagementRate: 0.03,
  currency: 'EUR',
  budgetMinor: 300_000,
  targetCpmMinor: 1_500,
  maxCpmMinor: 1_800,
  minCreators: 3,
  feeBps: 1_500,
};

export const MILA: CreatorProfile = {
  platform: 'tiktok',
  genres: ['beauty'],
  followers: 128_000,
  engagementRate: 0.089,
  avgViews: 52_000,
  audienceCountry: 'DE',
  audienceShare: 0.78,
  figuresSource: 'measured',
};

export const MILA_QUOTE = quote(EXAMPLE_TERMS, MILA);

export interface ExampleOffer {
  id: string;
  name: string;
  photo: string | null;
  amountMinor: number;
  expectedViews: number;
  qualityFactor: number;
  placedAt: string;
}

const offer = (id: string, name: string, photo: string | null, amount: number, expectedViews: number, qualityFactor: number): ExampleOffer => ({
  id,
  name,
  photo: photo ? `/img/creators/${photo}.jpg` : null,
  amountMinor: amount * 100,
  expectedViews,
  qualityFactor,
  placedAt: '2026-11-01T10:00:00.000Z',
});

export const EXAMPLE_OFFERS: readonly ExampleOffer[] = [
  offer('1', 'Jonas Reyes', 'jonasreyes', 521, 84_000, 0.98),
  offer('2', 'Julia Beck', 'juliabeck', 326, 31_160, 1.03),
  offer('3', 'Nova Kaya', null, 362, 30_400, 1.11),
  offer('4', 'Zoë Petrakis', 'zoe-petrakis', 530, 45_000, 1.05),
  offer('5', 'Mila Brandt', 'milabrandt', 581, 40_560, 1.1),
  offer('6', 'Thea Koch', 'theakoch', 452, 32_000, 1.05),
];
