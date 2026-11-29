import { CAMPAIGN_TYPES, CURRENCIES, GENRES, MARKETS, PLATFORMS } from '@bidbrief/domain';
import { z } from 'zod';

/** Request shapes. Anything that gets past these is safe to hand to the rules and the database. */

export const idParam = z.object({ id: z.uuid() });
export const creatorCampaignParams = z.object({ id: z.uuid(), campaignId: z.uuid() });
export const advertiserCampaignParams = z.object({ id: z.uuid(), campaignId: z.uuid() });

const genres = z.array(z.enum(GENRES)).refine((list) => new Set(list).size === list.length, 'Genres must be unique.');
const rate = z.number().min(0).max(1);
const moneyMinor = z.int().positive().max(100_000_000_00, 'An amount can be at most 100,000,000.');

/** Characters that take no space: a text made only of them looks empty. */
const INVISIBLE = /[\u200B-\u200F\u2060\uFEFF\u00AD]/g;
const visible = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((text) => text.replace(INVISIBLE, '').trim().length >= min, `Write at least ${min} visible characters.`);

/**
 * A profile picture or logo: a file served by this site, or a small image sent inline. The app
 * shrinks an uploaded photo before sending it. Left out means "keep what is there", null removes it.
 */
const image = z
  .union([
    z
      .string()
      .regex(/^\/img\/[A-Za-z0-9/_.-]{1,200}$/, 'Not a picture on this site.')
      .refine((path) => !path.includes('..'), 'Not a picture on this site.'),
    z
      .string()
      .max(200_000, 'This picture is too large.')
      .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/, 'Use a JPEG, PNG or WebP picture.'),
  ])
  .nullable()
  .optional();

/** A short text about the account. An empty text is stored as none. */
const shortText = z
  .string()
  .trim()
  .max(280)
  .transform((text) => (text === '' ? null : text))
  .nullable()
  .optional();

export const advertiserInput = z.object({
  name: z.string().trim().min(1).max(80),
  country: z.enum(MARKETS),
  logoUrl: image,
  about: shortText,
});

export const creatorInput = z.object({
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._]{2,30}$/, 'Use 2 to 30 lowercase letters, digits, dots or underscores.'),
  displayName: z.string().trim().min(1).max(80),
  platform: z.enum(PLATFORMS),
  genres: genres.min(1).max(3),
  followers: z.int().min(0).max(1_000_000_000),
  engagementRate: rate,
  avgViews: z.int().min(0).max(1_000_000_000),
  audienceCountry: z.enum(MARKETS),
  // Stored to three decimals, so anything under 0.1% would become zero.
  audienceShare: z.number().min(0.001, 'The audience share must be at least 0.1%.').max(1),
  displayCurrency: z.enum(CURRENCIES),
  avatarUrl: image,
  bio: shortText,
});

export const termsInput = z
  .object({
    platform: z.enum(PLATFORMS),
    market: z.enum(MARKETS),
    genres: genres.max(5),
    minFollowers: z.int().min(0).max(1_000_000_000),
    minEngagementRate: rate,
    currency: z.enum(CURRENCIES),
    budgetMinor: moneyMinor,
    targetCpmMinor: z.int().positive().max(1_000_00, 'A CPM can be at most 1,000.'),
    maxCpmMinor: z.int().positive().max(1_000_00, 'A CPM can be at most 1,000.'),
    minCreators: z.int().min(1).max(100),
  })
  .refine((terms) => terms.maxCpmMinor >= terms.targetCpmMinor, {
    path: ['maxCpmMinor'],
    message: 'The max CPM cannot be below the target CPM.',
  });

export const campaignInput = termsInput.and(
  z
    .object({
      title: visible(3, 120),
      brief: visible(10, 2000),
      type: z.enum(CAMPAIGN_TYPES),
      /** Either a duration from now, measured by the database clock, or an absolute time. */
      closesInSeconds: z.int().min(60).max(60 * 24 * 3600).optional(),
      biddingDeadline: z.iso
        .datetime({ offset: true })
        // The format allows a year 0, which the database does not have.
        .refine((text) => !text.startsWith('0000'), 'Not a real date.')
        .optional(),
    })
    .refine((input) => (input.closesInSeconds === undefined) !== (input.biddingDeadline === undefined), {
      path: ['biddingDeadline'],
      message: 'Give either closesInSeconds or biddingDeadline.',
    }),
);

export const bidInput = z.object({ amountMinor: moneyMinor });

export const deliveryInput = z.object({
  url: z
    .url({ protocol: /^https$/, message: 'Paste the full link to your video, starting with https://' })
    .max(300),
});

export type AdvertiserInput = z.infer<typeof advertiserInput>;
export type CreatorInput = z.infer<typeof creatorInput>;
export type TermsInput = z.infer<typeof termsInput>;
export type CampaignInput = z.infer<typeof campaignInput>;
