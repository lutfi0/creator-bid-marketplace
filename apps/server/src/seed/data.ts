import type { CampaignType, Currency, Genre, Market, Platform } from '@bidbrief/domain';

/**
 * Demo data. Every brand, creator, campaign and number in this file is invented.
 *
 * Only the starting points are written down here. Offers are generated from them through the same
 * matching and pricing rules the app uses, and past campaigns are closed by the same closing rule,
 * so the history a visitor sees is what the marketplace would really have produced.
 */

export interface BrandSeed {
  slug: string;
  name: string;
  country: Market;
  industry: string;
  about: string;
  /** False for a brand that has not uploaded a logo: the app then shows initials. */
  logo: boolean;
  /** How long ago the account was created. */
  joinedDaysAgo: number;
}

export const BRANDS: BrandSeed[] = [
  { slug: 'luma-beauty', name: 'Luma Beauty', country: 'DE', industry: 'Skincare', logo: true, joinedDaysAgo: 84, about: 'Skincare from Hamburg with short ingredient lists and nothing to hide.' },
  { slug: 'nova-records', name: 'Nova Records', country: 'DE', industry: 'Music label', logo: true, joinedDaysAgo: 80, about: 'An independent label from Berlin for pop, indie and late-night electronic.' },
  { slug: 'finly', name: 'Finly', country: 'DE', industry: 'Fintech app', logo: true, joinedDaysAgo: 77, about: 'An app that sets money aside for you before you can spend it.' },
  { slug: 'trailhead-outdoor', name: 'Trailhead Outdoor', country: 'US', industry: 'Outdoor gear', logo: true, joinedDaysAgo: 75, about: 'Packs and camp gear from Colorado, built for weekends that start on a Friday night.' },
  { slug: 'hafen-kaffee', name: 'Hafen Kaffee', country: 'DE', industry: 'Coffee roaster', logo: true, joinedDaysAgo: 70, about: 'A small roastery by the harbour. Beans by post, roasted the week they ship.' },
  { slug: 'pixelforge-games', name: 'Pixelforge Games', country: 'DE', industry: 'Games studio', logo: true, joinedDaysAgo: 66, about: 'A studio of forty people making co-op adventures for phone and console.' },
  { slug: 'maison-colette', name: 'Maison Colette', country: 'FR', industry: 'Fashion', logo: true, joinedDaysAgo: 61, about: 'Womenswear from Lyon, cut in small runs and made to be worn for years.' },
  { slug: 'pulse', name: 'Pulse', country: 'US', industry: 'Fitness app', logo: true, joinedDaysAgo: 58, about: 'Ten-minute workouts and a coach who answers. For people who are busy.' },
  { slug: 'northwind-audio', name: 'Northwind Audio', country: 'UK', industry: 'Headphones', logo: true, joinedDaysAgo: 52, about: 'Headphones and earbuds designed in Manchester and tuned by working musicians.' },
  { slug: 'wanderly', name: 'Wanderly', country: 'UK', industry: 'Travel app', logo: true, joinedDaysAgo: 47, about: 'Short trips planned in minutes: trains, a place to stay and one good dinner.' },
  { slug: 'ember-oak', name: 'Ember & Oak', country: 'US', industry: 'Food', logo: true, joinedDaysAgo: 43, about: 'Small-batch hot sauces and rubs, smoked over oak in Austin.' },
  { slug: 'streamhaus', name: 'Streamhaus', country: 'DE', industry: 'Streaming', logo: true, joinedDaysAgo: 64, about: 'German series and films, new every Friday.' },
  { slug: 'petit-four', name: 'Petit Four', country: 'FR', industry: 'Bakery delivery', logo: true, joinedDaysAgo: 38, about: 'Pastry from neighbourhood bakeries, delivered in Paris within the hour.' },
  { slug: 'kite', name: 'Kite', country: 'UK', industry: 'Productivity app', logo: true, joinedDaysAgo: 41, about: 'A notes app that turns what you write into a plan for the week.' },
];

export interface CreatorSeed {
  handle: string;
  name: string;
  platform: Platform;
  genres: Genre[];
  followers: number;
  engagementRate: number;
  avgViews: number;
  audienceCountry: Market;
  audienceShare: number;
  displayCurrency: Currency;
  /** True when the creator has a profile photo. The rest are shown as initials. */
  photo: boolean;
  bio: string | null;
}

type Row = [
  handle: string,
  name: string,
  platform: Platform,
  genres: Genre[],
  followers: number,
  engagementRate: number,
  avgViews: number,
  audienceCountry: Market,
  audienceShare: number,
  displayCurrency: Currency,
  photo: boolean,
  bio: string | null,
];

const Y = true;
const N = false;

// prettier-ignore
const CREATOR_ROWS: Row[] = [
  // TikTok, Germany
  ['milabrandt', 'Mila Brandt', 'tiktok', ['beauty', 'lifestyle'], 128_000, 0.089, 52_000, 'DE', 0.78, 'EUR', Y, 'Skincare without the twelve steps. Hamburg, mostly in a bathrobe.'],
  ['jonasreyes', 'Jonas Reyes', 'tiktok', ['comedy', 'lifestyle'], 310_000, 0.071, 120_000, 'DE', 0.7, 'EUR', Y, 'Sketches about flat shares, Deutsche Bahn and my mother.'],
  ['theakoch', 'Thea Koch', 'tiktok', ['beauty', 'fashion'], 46_000, 0.094, 21_000, 'DE', 0.84, 'EUR', Y, 'Make-up for people who have ten minutes.'],
  ['lisastern', 'Lisa Stern', 'tiktok', ['fashion', 'beauty'], 82_000, 0.066, 30_000, 'DE', 0.72, 'EUR', Y, 'Second-hand finds and how I wear them to the office.'],
  ['timkeller', 'Tim Keller', 'tiktok', ['finance', 'tech'], 64_000, 0.081, 28_000, 'DE', 0.81, 'EUR', Y, 'Money explained the way I wish someone had explained it to me at 20.'],
  ['elenafried', 'Elena Fried', 'tiktok', ['lifestyle', 'food', 'beauty'], 18_000, 0.102, 9_000, 'DE', 0.88, 'EUR', N, 'Small flat, big breakfasts.'],
  ['marconeri', 'Marco Neri', 'tiktok', ['music', 'comedy'], 540_000, 0.058, 210_000, 'DE', 0.62, 'EUR', Y, 'Producer. I turn your voice notes into songs.'],
  ['juliabeck', 'Julia Beck', 'tiktok', ['fitness', 'lifestyle'], 95_000, 0.079, 41_000, 'DE', 0.76, 'EUR', Y, 'Strength training for beginners, no shouting.'],
  ['novakaya', 'Nova Kaya', 'tiktok', ['music', 'lifestyle'], 72_000, 0.09, 38_000, 'DE', 0.8, 'EUR', N, null],
  ['pauladler', 'Paul Adler', 'tiktok', ['tech', 'gaming', 'finance'], 150_000, 0.062, 60_000, 'DE', 0.74, 'EUR', Y, 'Gadgets I bought so you do not have to.'],
  ['sofiehahn', 'Sofie Hahn', 'tiktok', ['beauty', 'fashion'], 1_400_000, 0.069, 620_000, 'DE', 0.66, 'EUR', Y, 'Beauty editor turned full-time creator. Berlin and Milan.'],
  ['benruiz', 'Ben Ruiz', 'tiktok', ['music'], 8_000, 0.11, 5_000, 'DE', 0.9, 'EUR', N, 'Bedroom guitar, one take.'],
  ['finnweber', 'Finn Weber', 'tiktok', ['gaming', 'tech'], 240_000, 0.068, 98_000, 'DE', 0.73, 'EUR', Y, 'Indie games, honest first impressions, too much coffee.'],
  ['aylinyildiz', 'Aylin Yıldız', 'tiktok', ['food', 'lifestyle'], 112_000, 0.083, 47_000, 'DE', 0.81, 'EUR', Y, 'My grandmother’s recipes, my shortcuts.'],
  ['maxsommer', 'Max Sommer', 'tiktok', ['fitness'], 38_000, 0.088, 16_000, 'DE', 0.86, 'EUR', N, null],
  ['gretalindqvist', 'Greta Lindqvist', 'tiktok', ['travel', 'lifestyle'], 67_000, 0.076, 27_000, 'DE', 0.64, 'EUR', Y, 'Night trains and where they take you.'],
  ['kochmitjo', 'Jo', 'tiktok', ['food'], 22_000, 0.097, 11_000, 'DE', 0.9, 'EUR', N, 'One pan. That is the whole concept.'],
  ['zoe.petrakis', 'Zoë Petrakis', 'tiktok', ['fashion', 'beauty', 'lifestyle'], 410_000, 0.071, 165_000, 'DE', 0.68, 'EUR', Y, 'Stylist. Outfits from what is already in your wardrobe.'],
  ['tinyplantshelf', 'Mara Engel', 'tiktok', ['lifestyle'], 1_500, 0.13, 900, 'DE', 0.92, 'EUR', N, 'Forty plants, one windowsill.'],
  ['drhannahvonlichtenberg', 'Dr. Hannah-Sophie von Lichtenberg-Brandenstein', 'tiktok', ['finance', 'lifestyle'], 58_000, 0.07, 24_000, 'DE', 0.83, 'EUR', Y, 'Economist. Pensions, taxes and other things nobody taught us.'],
  ['lukasbauer', 'Lukas Bauer', 'tiktok', ['comedy', 'gaming'], 3_200_000, 0.072, 1_300_000, 'DE', 0.61, 'EUR', Y, 'I lose at video games in front of three million people.'],

  // Instagram, Germany
  ['annawolf', 'Anna Wolf', 'instagram', ['music', 'lifestyle'], 60_000, 0.058, 22_000, 'DE', 0.77, 'EUR', Y, 'Singer-songwriter from Leipzig. New songs first, here.'],
  ['leonhart', 'Leon Hart', 'instagram', ['comedy', 'music'], 210_000, 0.049, 70_000, 'DE', 0.69, 'EUR', N, 'Musical comedy. Yes, that is a job.'],
  ['clarameier', 'Clara Meier', 'instagram', ['lifestyle', 'travel'], 34_000, 0.071, 12_000, 'DE', 0.82, 'EUR', Y, 'Weekends within three hours of Munich.'],
  ['davidoss', 'David Oss', 'instagram', ['music'], 15_000, 0.066, 6_500, 'DE', 0.85, 'EUR', N, null],
  ['miraschneider', 'Mira Schneider', 'instagram', ['beauty', 'lifestyle'], 88_000, 0.057, 30_000, 'DE', 0.79, 'EUR', Y, 'Sensitive skin, tested patiently.'],
  ['jannikvogt', 'Jannik Vogt', 'instagram', ['fitness', 'food'], 44_000, 0.066, 15_000, 'DE', 0.84, 'EUR', N, 'Meal prep for people who train before work.'],
  ['emrecelik', 'Emre Çelik', 'instagram', ['fashion', 'lifestyle'], 132_000, 0.051, 44_000, 'DE', 0.72, 'EUR', N, 'Menswear, tailoring and the occasional sneaker.'],
  ['paulinekrueger', 'Pauline Krüger', 'instagram', ['travel', 'food'], 23_000, 0.069, 8_500, 'DE', 0.8, 'EUR', Y, 'Eating my way through small towns.'],
  ['tomhaas', 'Tom Haas', 'instagram', ['tech', 'gaming'], 76_000, 0.05, 25_000, 'DE', 0.75, 'EUR', N, null],
  ['idafischer', 'Ida Fischer', 'instagram', ['beauty', 'fashion'], 310_000, 0.048, 98_000, 'DE', 0.7, 'EUR', Y, 'Hair, mostly. Sometimes everything else.'],

  // TikTok, United States
  ['devonbrooks', 'Devon Brooks', 'tiktok', ['comedy', 'lifestyle'], 520_000, 0.07, 205_000, 'US', 0.74, 'USD', Y, 'Office humour from someone who still works in one.'],
  ['priyanair', 'Priya Nair', 'tiktok', ['beauty', 'fashion'], 96_000, 0.082, 41_000, 'US', 0.78, 'USD', Y, 'Drugstore beauty that performs.'],
  ['calebstone', 'Caleb Stone', 'tiktok', ['gaming', 'tech'], 180_000, 0.069, 72_000, 'US', 0.7, 'USD', N, 'Speedruns and the stories behind them.'],
  ['harperlane', 'Harper Lane', 'tiktok', ['food', 'lifestyle'], 41_000, 0.091, 19_000, 'US', 0.85, 'USD', Y, 'Weeknight dinners for two, under thirty minutes.'],
  ['marcusreed', 'Marcus Reed', 'tiktok', ['fitness'], 260_000, 0.075, 104_000, 'US', 0.77, 'USD', Y, 'Former college sprinter. Mobility first.'],
  ['ellie.tran', 'Ellie Tran', 'tiktok', ['finance', 'tech'], 54_000, 0.079, 23_000, 'US', 0.82, 'USD', N, null],
  ['sagemartinez', 'Sage Martinez', 'tiktok', ['music', 'comedy'], 135_000, 0.081, 58_000, 'US', 0.76, 'USD', Y, 'I write a song about your comment.'],
  ['wyattcole', 'Wyatt Cole', 'tiktok', ['travel'], 29_000, 0.086, 13_000, 'US', 0.8, 'USD', N, 'Van, dog, national parks.'],

  // Instagram, United States
  ['rileyshaw', 'Riley Shaw', 'instagram', ['travel', 'fitness'], 180_000, 0.055, 64_000, 'US', 0.71, 'USD', Y, 'Trail runner. Routes, gear and bad weather.'],
  ['maya.ortiz', 'Maya Ortiz', 'instagram', ['fitness', 'lifestyle'], 52_000, 0.064, 19_000, 'US', 0.79, 'USD', Y, 'Pilates teacher in Austin.'],
  ['jakefield', 'Jake Field', 'instagram', ['travel'], 420_000, 0.047, 150_000, 'US', 0.68, 'USD', N, null],
  ['noracole', 'Nora Cole', 'instagram', ['lifestyle', 'food'], 27_000, 0.074, 10_000, 'US', 0.83, 'USD', Y, 'Farmers’ market hauls and what became of them.'],
  ['amaraokafor', 'Amara Okafor', 'instagram', ['beauty', 'lifestyle'], 145_000, 0.056, 50_000, 'US', 0.76, 'USD', Y, 'Skin first, make-up second.'],
  ['tylerbennett', 'Tyler Bennett', 'instagram', ['food', 'travel'], 68_000, 0.054, 22_000, 'US', 0.8, 'USD', N, 'Barbecue road trips.'],
  ['lunareyes', 'Luna Reyes', 'instagram', ['fashion', 'music'], 240_000, 0.05, 78_000, 'US', 0.72, 'USD', Y, 'Vintage dealer in Los Angeles. Stage outfits on request.'],
  ['gracekim', 'Grace Kim', 'instagram', ['tech', 'finance'], 36_000, 0.067, 12_500, 'US', 0.84, 'USD', N, 'Product designer. Tools I actually keep using.'],

  // TikTok, United Kingdom
  ['oliviagray', 'Olivia Gray', 'tiktok', ['beauty', 'fashion'], 220_000, 0.072, 95_000, 'UK', 0.7, 'EUR', Y, 'Get ready with me, London edition.'],
  ['harrywhitlock', 'Harry Whitlock', 'tiktok', ['comedy', 'food'], 290_000, 0.07, 118_000, 'UK', 0.75, 'EUR', Y, 'Reviewing meal deals like a wine critic.'],
  ['imogenclarke', 'Imogen Clarke', 'tiktok', ['lifestyle', 'travel'], 74_000, 0.08, 31_000, 'UK', 0.82, 'EUR', N, null],
  ['rohanpatel', 'Rohan Patel', 'tiktok', ['tech', 'finance'], 51_000, 0.078, 21_000, 'UK', 0.8, 'EUR', N, 'Software engineer. Side projects and what they earn.'],
  ['freyaashworth', 'Freya Ashworth', 'tiktok', ['beauty', 'fitness'], 128_000, 0.076, 53_000, 'UK', 0.77, 'EUR', Y, 'Running, recovery and the skincare in between.'],
  ['alfiegreen', 'Alfie Green', 'tiktok', ['music', 'gaming'], 19_000, 0.095, 9_000, 'UK', 0.88, 'EUR', N, 'Game soundtracks on a cheap keyboard.'],

  // Instagram, United Kingdom
  ['siennamoore', 'Sienna Moore', 'instagram', ['fashion', 'lifestyle'], 205_000, 0.05, 66_000, 'UK', 0.73, 'EUR', Y, 'Capsule wardrobes for a small rail.'],
  ['ollie.barnes', 'Ollie Barnes', 'instagram', ['fitness', 'food'], 47_000, 0.064, 16_000, 'UK', 0.81, 'EUR', N, null],
  ['niamhdoyle', 'Niamh Doyle', 'instagram', ['travel', 'lifestyle'], 92_000, 0.055, 31_000, 'UK', 0.7, 'EUR', Y, 'Slow travel by train and ferry.'],
  ['kofimensah', 'Kofi Mensah', 'instagram', ['music', 'comedy'], 33_000, 0.068, 11_500, 'UK', 0.83, 'EUR', N, 'DJ. Crate digging on Sundays.'],

  // TikTok, France
  ['camilleroy', 'Camille Roy', 'tiktok', ['fashion'], 90_000, 0.077, 40_000, 'FR', 0.8, 'EUR', Y, 'Paris, flea markets, one coat too many.'],
  ['leamoreau', 'Léa Moreau', 'tiktok', ['beauty', 'lifestyle'], 160_000, 0.078, 68_000, 'FR', 0.82, 'EUR', Y, 'Pharmacy skincare, explained by a pharmacist.'],
  ['hugolefevre', 'Hugo Lefèvre', 'tiktok', ['food', 'comedy'], 85_000, 0.074, 35_000, 'FR', 0.85, 'EUR', N, 'Cooking badly on purpose, then properly.'],
  ['inesdubois', 'Inès Dubois', 'tiktok', ['fashion', 'travel'], 43_000, 0.089, 19_000, 'FR', 0.86, 'EUR', N, null],
  ['theobernard', 'Théo Bernard', 'tiktok', ['gaming', 'tech'], 230_000, 0.067, 90_000, 'FR', 0.78, 'EUR', N, 'Retro consoles, repaired on camera.'],

  // Instagram, France
  ['chloemartin', 'Chloé Martin', 'instagram', ['lifestyle', 'food', 'travel'], 61_000, 0.058, 20_000, 'FR', 0.8, 'EUR', Y, 'A table for one, all over France.'],
  ['julesgarnier', 'Jules Garnier', 'instagram', ['music', 'fashion'], 28_000, 0.07, 10_000, 'FR', 0.84, 'EUR', N, 'Bass player. Touring diary.'],
];

export const CREATORS: CreatorSeed[] = CREATOR_ROWS.map(
  ([handle, name, platform, genres, followers, engagementRate, avgViews, audienceCountry, audienceShare, displayCurrency, photo, bio]) => ({
    handle,
    name,
    platform,
    genres,
    followers,
    engagementRate,
    avgViews,
    audienceCountry,
    audienceShare,
    displayCurrency,
    photo,
    bio,
  }),
);

/** A handle as a file name: dots are not welcome in every tool that touches these files. */
export function photoFileName(handle: string): string {
  return `${handle.replaceAll('.', '-')}.jpg`;
}

/** The creators who have a profile photo, as the files the web app has to serve under /img/creators/. */
export const CREATOR_PHOTO_HANDLES: string[] = CREATORS.filter((creator) => creator.photo).map((creator) => creator.handle);

export const HOUR = 3600;
export const DAY = 24 * HOUR;

export interface CampaignSeed {
  brand: string;
  title: string;
  brief: string;
  type: CampaignType;
  platform: Platform;
  market: Market;
  genres: Genre[];
  minFollowers: number;
  minEngagementRate: number;
  currency: Currency;
  budgetMinor: number;
  targetCpmMinor: number;
  maxCpmMinor: number;
  minCreators: number;
  /** How long before now the campaign was published, in days. */
  openedDaysAgo: number;
  /**
   * When bidding ends, in seconds from the moment the demo data is added. Negative is in the past.
   * A past campaign is closed while the data is added, unless `leaveForWorker` is set.
   */
  closesIn: number;
  /** A campaign that is already due but left open, so the scheduled job closes it on its first run. */
  leaveForWorker?: boolean;
  /** Offers that must exist: a handle and the offer as a multiple of that creator's suggested price. */
  bids?: [handle: string, factor: number][];
  /** How many more offers to generate from the creators who match. */
  offers: number;
  /** Creators who must not get a generated offer. */
  skip?: string[];
}

const eur = (amount: number): number => amount * 100;

// prettier-ignore
export const CAMPAIGNS: CampaignSeed[] = [
  /* ---------- Open: the six campaigns the README tour walks through ---------- */
  {
    brand: 'Luma Beauty', title: 'Launch of the Glow Renew Serum', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'Show how the Glow Renew Serum fits into your morning routine in a 15 to 30 second video. Texture, how it feels after a week, and your honest impression. No scripted claims.',
    genres: ['beauty', 'lifestyle', 'fashion'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(12_000), targetCpmMinor: 1500, maxCpmMinor: 1800, minCreators: 6,
    openedDaysAgo: 2, closesIn: 3 * DAY, bids: [['theakoch', 0.95], ['lisastern', 1.1], ['juliabeck', 1.0]], offers: 4, skip: ['milabrandt'],
  },
  {
    brand: 'Nova Records', title: 'New single: "Far From Home"', type: 'music', platform: 'instagram', market: 'DE',
    brief: 'Use the official sound of "Far From Home" in a Reel that fits your usual content. A drive, a walk, a moment that feels like leaving. At least 10 seconds of the chorus.',
    genres: ['music', 'lifestyle', 'comedy'], minFollowers: 5_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(6_000), targetCpmMinor: 1400, maxCpmMinor: 1700, minCreators: 5,
    openedDaysAgo: 3, closesIn: DAY + 4 * HOUR, bids: [['annawolf', 1.0], ['leonhart', 0.9]], offers: 4,
  },
  {
    brand: 'Finly', title: 'Try the smarter way to save', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'Walk through setting a savings goal in the Finly app and show the first week. Speak to people who have never used a budgeting app. Link in bio for the install.',
    genres: ['finance', 'tech', 'lifestyle'], minFollowers: 15_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(8_000), targetCpmMinor: 1800, maxCpmMinor: 2200, minCreators: 4,
    openedDaysAgo: 2, closesIn: 5 * DAY, bids: [['timkeller', 1.05], ['milabrandt', 1.0]], offers: 4,
  },
  {
    brand: 'Trailhead Outdoor', title: 'Trail season kickoff', type: 'product', platform: 'instagram', market: 'US',
    brief: 'Take the Ridgeline 30 pack on a real day hike and show what you carry. One Reel, shot outdoors, with the pack clearly visible for at least five seconds.',
    genres: ['travel', 'fitness', 'lifestyle'], minFollowers: 20_000, minEngagementRate: 0.03,
    currency: 'USD', budgetMinor: eur(15_000), targetCpmMinor: 2000, maxCpmMinor: 2500, minCreators: 5,
    openedDaysAgo: 4, closesIn: 2 * DAY, bids: [['maya.ortiz', 1.0], ['noracole', 1.15]], offers: 3,
  },
  {
    // Closes a few minutes after the first start, so the scheduled close can be watched live.
    brand: 'Luma Beauty', title: 'Winter skin routine', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'Your winter skincare routine with the Luma Barrier Cream as one step. Keep it natural: we would rather see a real bathroom shelf than a studio.',
    genres: ['beauty', 'lifestyle', 'fashion'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(3_000), targetCpmMinor: 1500, maxCpmMinor: 1800, minCreators: 4,
    openedDaysAgo: 2, closesIn: 4 * 60,
    bids: [['milabrandt', 1.0], ['theakoch', 0.9], ['lisastern', 1.15], ['elenafried', 1.05], ['juliabeck', 0.95], ['jonasreyes', 1.1], ['novakaya', 1.15]],
    offers: 0,
  },
  {
    // Its deadline has passed. The worker closes it on its first run.
    brand: 'Nova Records', title: 'Night Drive EP teaser', type: 'music', platform: 'tiktok', market: 'DE',
    brief: 'Use the teaser sound from the Night Drive EP in a short video shot after dark. City lights, a late train, headphones on. The sound has to be audible for the whole clip.',
    genres: ['music', 'comedy', 'lifestyle'], minFollowers: 5_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(3_000), targetCpmMinor: 1300, maxCpmMinor: 1600, minCreators: 5,
    openedDaysAgo: 2, closesIn: -60, leaveForWorker: true,
    bids: [['novakaya', 0.95], ['marconeri', 1.0], ['jonasreyes', 1.05], ['benruiz', 1.0], ['elenafried', 1.2], ['milabrandt', 1.1], ['juliabeck', 0.9]],
    offers: 0,
  },

  /* ---------- Open: the rest of the marketplace ---------- */
  {
    brand: 'Hafen Kaffee', title: 'Cold brew, zero effort', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'We send you the Hafen cold brew bags: drop one in water before bed, coffee by morning. Show the evening and the first glass. Please no latte art, this one is about how little work it is.',
    genres: ['food', 'lifestyle', 'comedy'], minFollowers: 8_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(4_500), targetCpmMinor: 1200, maxCpmMinor: 1500, minCreators: 5,
    openedDaysAgo: 5, closesIn: 9 * HOUR, offers: 7, skip: ['milabrandt'],
  },
  {
    brand: 'Nova Records', title: 'Sommerregen (acoustic)', type: 'music', platform: 'tiktok', market: 'DE',
    brief: 'The acoustic version of "Sommerregen" is out on Friday. Use the sound under something quiet: rain on a window, a slow morning, packing a bag. The first verse works best, and the song title goes in the caption.',
    genres: ['music', 'lifestyle', 'comedy', 'beauty'], minFollowers: 5_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(3_500), targetCpmMinor: 1200, maxCpmMinor: 1500, minCreators: 6,
    openedDaysAgo: 4, closesIn: 22 * HOUR, bids: [['milabrandt', 0.95]], offers: 8,
  },
  {
    brand: 'Streamhaus', title: 'Stadtlichter, season two', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'Season two of "Stadtlichter" starts on the 12th. React to the trailer, tell us which character you would not lend money to, or film your sofa set-up for the premiere. Any genre is welcome as long as the series title and the start date are said out loud.',
    genres: [], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(15_000), targetCpmMinor: 1200, maxCpmMinor: 1500, minCreators: 8,
    openedDaysAgo: 6, closesIn: 18 * HOUR, offers: 12, skip: ['milabrandt'],
  },
  {
    brand: 'Kite', title: 'Notes that plan your week', type: 'app', platform: 'tiktok', market: 'UK',
    brief: 'Dump a messy Sunday-evening list into Kite and show the week it builds from it. We want the real list, including the things you have been putting off. Screen recording plus your face in the corner is ideal.',
    genres: ['tech', 'finance', 'lifestyle'], minFollowers: 10_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(3_500), targetCpmMinor: 1400, maxCpmMinor: 1800, minCreators: 3,
    openedDaysAgo: 3, closesIn: 2 * DAY + 6 * HOUR, offers: 3,
  },
  {
    brand: 'Finly', title: 'Round-ups: spare change, real savings', type: 'app', platform: 'instagram', market: 'DE',
    brief: 'Turn on round-ups in Finly for one week and show what collected: every card payment is rounded up and the difference is saved. Tell people what the week added up to, in euros, on screen.',
    genres: ['finance', 'tech', 'lifestyle', 'travel'], minFollowers: 10_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(5_000), targetCpmMinor: 1600, maxCpmMinor: 1900, minCreators: 4,
    openedDaysAgo: 1, closesIn: 3 * DAY + 5 * HOUR, offers: 4,
  },
  {
    brand: 'Northwind Audio', title: 'Aria Buds: the commute test', type: 'product', platform: 'tiktok', market: 'UK',
    brief: 'Take the Aria Buds on your actual commute: tube, bus, bike, whatever it is. Switch noise cancelling on at the loudest point and let people hear the difference in your reaction, not in a spec list.',
    genres: ['tech', 'music', 'lifestyle', 'comedy', 'gaming'], minFollowers: 15_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(7_000), targetCpmMinor: 1400, maxCpmMinor: 1700, minCreators: 4,
    openedDaysAgo: 2, closesIn: 4 * DAY + 2 * HOUR, offers: 4,
  },
  {
    brand: 'Maison Colette', title: 'La capsule d’automne', type: 'product', platform: 'instagram', market: 'FR',
    brief: 'Five pieces, one week. We lend you the autumn capsule and you show how you wore it from Monday to Friday. Natural light, your own shoes, no flat lays.',
    genres: ['fashion', 'lifestyle', 'music', 'travel', 'food'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(5_000), targetCpmMinor: 1400, maxCpmMinor: 1700, minCreators: 3,
    openedDaysAgo: 3, closesIn: 6 * DAY, offers: 2,
  },
  {
    brand: 'Luma Beauty', title: 'SPF, every single day', type: 'product', platform: 'instagram', market: 'DE',
    brief: 'One Reel about wearing the Luma Daily SPF 50 on an ordinary grey day. Show the amount you use, how it sits under make-up or on bare skin, and say why you wear it when the sun is not out.',
    genres: ['beauty', 'lifestyle', 'fashion'], minFollowers: 15_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(9_000), targetCpmMinor: 1500, maxCpmMinor: 1800, minCreators: 5,
    openedDaysAgo: 1, closesIn: 7 * DAY, offers: 5,
  },
  {
    brand: 'Pulse', title: 'Seven-day reset challenge', type: 'app', platform: 'tiktok', market: 'US',
    brief: 'Do the seven-day reset in the Pulse app and cut it into one video: day one, the day you nearly skipped, and day seven. Ten minutes a day is the promise, so show the timer.',
    genres: ['fitness', 'lifestyle', 'comedy'], minFollowers: 20_000, minEngagementRate: 0.04,
    currency: 'USD', budgetMinor: eur(18_000), targetCpmMinor: 1700, maxCpmMinor: 2100, minCreators: 6,
    openedDaysAgo: 2, closesIn: 8 * DAY, offers: 6,
  },
  {
    brand: 'Petit Four', title: 'Le goûter, livré', type: 'app', platform: 'tiktok', market: 'FR',
    brief: 'Order an afternoon box in the Petit Four app and film it from the tap to the first bite. Paris only for now. We care more about the knock on the door than about the unboxing.',
    genres: ['food', 'lifestyle', 'comedy', 'beauty'], minFollowers: 10_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(4_000), targetCpmMinor: 1100, maxCpmMinor: 1400, minCreators: 3,
    openedDaysAgo: 0, closesIn: 10 * DAY, offers: 0,
  },
  {
    brand: 'Pixelforge Games', title: 'Emberfall: launch week', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'Emberfall launches on the 20th. Play the first co-op dungeon with a friend and post the moment it went wrong. Gameplay capture is provided on request, but your own footage and your own voice always do better.',
    genres: ['gaming', 'tech', 'comedy'], minFollowers: 20_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(60_000), targetCpmMinor: 1300, maxCpmMinor: 1600, minCreators: 6,
    openedDaysAgo: 1, closesIn: 12 * DAY, offers: 6,
  },
  {
    brand: 'Trailhead Outdoor', title: 'Camp kitchen, first light', type: 'product', platform: 'tiktok', market: 'US',
    brief: 'Cook breakfast outside on the Trailhead two-burner stove. A trailhead car park counts, a back garden does not. Show the set-up time honestly, wind included.',
    genres: ['travel', 'food', 'lifestyle', 'fitness'], minFollowers: 15_000, minEngagementRate: 0.04,
    currency: 'USD', budgetMinor: eur(12_000), targetCpmMinor: 1700, maxCpmMinor: 2100, minCreators: 5,
    openedDaysAgo: 0, closesIn: 13 * DAY, offers: 4,
  },
  {
    brand: 'Wanderly', title: '48 hours, one carry-on', type: 'app', platform: 'instagram', market: 'UK',
    brief: 'Let Wanderly plan a two-night trip from your nearest station and go. One Reel covering the plan it gave you, what you kept and what you changed. Mention what the whole trip cost.',
    genres: ['travel', 'lifestyle', 'food', 'fashion'], minFollowers: 20_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(6_000), targetCpmMinor: 1700, maxCpmMinor: 2000, minCreators: 3,
    openedDaysAgo: 5, closesIn: 15 * DAY, offers: 3,
  },
  {
    brand: 'Ember & Oak', title: 'Smoked honey hot sauce drop', type: 'product', platform: 'instagram', market: 'US',
    brief: 'The smoked honey batch is 4,000 bottles and then it is gone. Put it on something it has no business being on (ice cream is taken) and show your first reaction, unedited.',
    genres: ['food', 'lifestyle', 'travel'], minFollowers: 15_000, minEngagementRate: 0.03,
    currency: 'USD', budgetMinor: eur(9_000), targetCpmMinor: 2000, maxCpmMinor: 2400, minCreators: 4,
    openedDaysAgo: 0, closesIn: 20 * DAY, offers: 1,
  },

  /* ---------- Open: more for the German market, where most of the demo's creators are ---------- */
  {
    brand: 'Northwind Audio', title: 'Commute, cancelled', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'Take the Northwind Air buds on your usual commute. Start with the noise of the platform or the tram, switch on noise cancelling on camera and let the silence do the talking. No spec lists, one honest sentence about the fit.',
    genres: ['tech', 'lifestyle', 'music', 'beauty'], minFollowers: 15_000, minEngagementRate: 0.035,
    currency: 'EUR', budgetMinor: eur(9_000), targetCpmMinor: 1600, maxCpmMinor: 1900, minCreators: 5,
    openedDaysAgo: 1, closesIn: 6 * DAY + 5 * HOUR, offers: 6, skip: ['milabrandt'],
  },
  {
    brand: 'Maison Colette', title: 'One coat, five days', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'Style the Colette wool coat five ways across a working week: one look per day, one cut per look. Show how it moves when you walk. The coat is yours to keep.',
    genres: ['fashion', 'beauty', 'lifestyle'], minFollowers: 20_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(14_000), targetCpmMinor: 1700, maxCpmMinor: 2100, minCreators: 6,
    openedDaysAgo: 1, closesIn: 9 * DAY, bids: [['lisastern', 1.0]], offers: 5, skip: ['milabrandt'],
  },
  {
    brand: 'Pulse', title: 'Ten minutes before coffee', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'Do the ten-minute morning session in the Pulse app for a week and film day one and day seven. We want the honest version, including the day you nearly skipped. Show the streak screen at the end.',
    genres: ['fitness', 'lifestyle', 'beauty'], minFollowers: 10_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(7_500), targetCpmMinor: 1500, maxCpmMinor: 1800, minCreators: 5,
    openedDaysAgo: 2, closesIn: 4 * DAY + 3 * HOUR, bids: [['juliabeck', 0.95]], offers: 6, skip: ['milabrandt'],
  },
  {
    brand: 'Wanderly', title: 'A weekend for under 150 euros', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'Plan a two-night city trip in the Wanderly app with a budget of 150 euros and take us along. Show the plan screen once, then the trip. Tell people what you would do differently.',
    genres: ['travel', 'lifestyle', 'food'], minFollowers: 10_000, minEngagementRate: 0.035,
    currency: 'EUR', budgetMinor: eur(10_000), targetCpmMinor: 1600, maxCpmMinor: 2000, minCreators: 5,
    openedDaysAgo: 3, closesIn: 12 * DAY, offers: 5, skip: ['milabrandt'],
  },
  {
    brand: 'Hafen Kaffee', title: 'The Sunday pour-over', type: 'product', platform: 'instagram', market: 'DE',
    brief: 'A slow Reel of your Sunday coffee with the Hafen house roast: the bloom, the pour, the first sip. Natural sound if you can. Mention where the beans are from only if it comes naturally.',
    genres: ['food', 'lifestyle', 'travel'], minFollowers: 8_000, minEngagementRate: 0.035,
    currency: 'EUR', budgetMinor: eur(4_500), targetCpmMinor: 1500, maxCpmMinor: 1800, minCreators: 4,
    openedDaysAgo: 2, closesIn: 5 * DAY + 8 * HOUR, offers: 5,
  },
  {
    brand: 'Pixelforge Games', title: 'Emberfall: first hour', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'Play the first hour of Emberfall and cut it down to the thirty seconds that would make a friend download it. Your real reactions, no trailer footage. Avoid spoilers past the lighthouse.',
    genres: ['gaming', 'comedy', 'tech'], minFollowers: 20_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(16_000), targetCpmMinor: 1700, maxCpmMinor: 2100, minCreators: 6,
    openedDaysAgo: 1, closesIn: 7 * DAY, offers: 6,
  },
  {
    brand: 'Kite', title: 'A messy Monday, planned over lunch', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'Open Kite on a page of messy Monday notes and let it turn them into a plan for the week, during your lunch break. Screen recording plus your face in the corner is fine. Show the one feature you would actually miss.',
    genres: ['tech', 'finance', 'lifestyle'], minFollowers: 12_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(6_000), targetCpmMinor: 1800, maxCpmMinor: 2200, minCreators: 4,
    openedDaysAgo: 0, closesIn: 14 * DAY, offers: 3, skip: ['milabrandt'],
  },
  {
    brand: 'Nova Records', title: 'Kleine Pausen (EP)', type: 'music', platform: 'tiktok', market: 'DE',
    brief: 'Use any track from the "Kleine Pausen" EP under a small break in your day: the coffee, the window, the walk around the block. Keep the sound audible throughout and tag the artist.',
    genres: ['music', 'lifestyle', 'beauty', 'fashion'], minFollowers: 5_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(5_000), targetCpmMinor: 1300, maxCpmMinor: 1600, minCreators: 6,
    openedDaysAgo: 1, closesIn: 3 * DAY + 6 * HOUR, offers: 7, skip: ['milabrandt'],
  },

  /* ---------- Closed: the last two months ---------- */
  {
    brand: 'Streamhaus', title: 'Tatort Sofa: watch party', type: 'app', platform: 'instagram', market: 'DE',
    brief: 'Host a watch party for the Sunday crime film on Streamhaus and post a Reel from the evening: the snacks, the wrong guesses, the moment someone called the killer.',
    genres: ['comedy', 'lifestyle', 'music', 'fashion'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(6_000), targetCpmMinor: 1500, maxCpmMinor: 1800, minCreators: 4,
    openedDaysAgo: 64, closesIn: -57 * DAY, offers: 6,
  },
  {
    brand: 'Luma Beauty', title: 'Overnight Repair Mask: first week', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'Use the Overnight Repair Mask for seven nights and film night one and morning eight. Same light, same spot. Say what changed and what did not.',
    genres: ['beauty', 'lifestyle', 'fashion'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(9_000), targetCpmMinor: 1500, maxCpmMinor: 1800, minCreators: 5,
    openedDaysAgo: 60, closesIn: -52 * DAY, bids: [['milabrandt', 0.92]], offers: 8,
  },
  {
    brand: 'Nova Records', title: 'Atlas (Live in Köln)', type: 'music', platform: 'instagram', market: 'DE',
    brief: 'The live recording of "Atlas" from the Köln show is out. Use the crowd part from 1:40 in a Reel about a night you did not want to end.',
    genres: ['music', 'lifestyle', 'comedy'], minFollowers: 5_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(4_000), targetCpmMinor: 1400, maxCpmMinor: 1700, minCreators: 4,
    openedDaysAgo: 55, closesIn: -48 * DAY, offers: 6,
  },
  {
    brand: 'Hafen Kaffee', title: 'Sunday slow pour', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'A pour-over with our Ethiopia roast on a slow Sunday. We send beans and a paper filter set. No voice-over needed: the kettle and the drip are the soundtrack.',
    genres: ['food', 'lifestyle'], minFollowers: 8_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(3_000), targetCpmMinor: 1200, maxCpmMinor: 1500, minCreators: 4,
    openedDaysAgo: 50, closesIn: -44 * DAY, bids: [['milabrandt', 0.95]], offers: 6,
  },
  {
    brand: 'Trailhead Outdoor', title: 'Ridgeline 30: first miles', type: 'product', platform: 'instagram', market: 'US',
    brief: 'First outing with the Ridgeline 30. Pack it on camera, weigh it if you can, and tell us one thing you would change. We read every one of those.',
    genres: ['travel', 'fitness', 'lifestyle'], minFollowers: 20_000, minEngagementRate: 0.03,
    currency: 'USD', budgetMinor: eur(10_000), targetCpmMinor: 2000, maxCpmMinor: 2500, minCreators: 4,
    openedDaysAgo: 47, closesIn: -40 * DAY, offers: 6,
  },
  {
    brand: 'Streamhaus', title: 'Stadtlichter: premiere night', type: 'app', platform: 'tiktok', market: 'DE',
    brief: '"Stadtlichter" premieres on Friday. Watch episode one and post your reaction to the last two minutes without spoiling them. Mention that the first episode is free.',
    genres: [], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(12_000), targetCpmMinor: 1200, maxCpmMinor: 1500, minCreators: 8,
    openedDaysAgo: 43, closesIn: -37 * DAY, bids: [['milabrandt', 1.0]], offers: 12,
  },
  {
    brand: 'Kite', title: 'Notes for founders', type: 'app', platform: 'instagram', market: 'FR',
    brief: 'How you run a week of investor calls out of one Kite notebook. A walkthrough for people who are building a company, in French.',
    genres: ['finance'], minFollowers: 20_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(2_000), targetCpmMinor: 1400, maxCpmMinor: 1700, minCreators: 2,
    openedDaysAgo: 41, closesIn: -35 * DAY, offers: 0,
  },
  {
    brand: 'Pulse', title: 'Morning mobility in five', type: 'app', platform: 'tiktok', market: 'US',
    brief: 'The five-minute morning mobility session in Pulse, filmed where you really do it: next to the bed, in the hallway, wherever. Follow along with the app on screen.',
    genres: ['fitness', 'lifestyle', 'comedy', 'food'], minFollowers: 15_000, minEngagementRate: 0.04,
    currency: 'USD', budgetMinor: eur(9_000), targetCpmMinor: 1700, maxCpmMinor: 2100, minCreators: 4,
    openedDaysAgo: 39, closesIn: -33 * DAY, offers: 5,
  },
  {
    brand: 'Luma Beauty', title: 'Glow Renew: sneak peek', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'A first look at the Glow Renew Serum before it is in shops: unbox the sample, first application, first thought. A small first round with a handful of early voices.',
    genres: ['beauty', 'fashion', 'lifestyle'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(2_400), targetCpmMinor: 1400, maxCpmMinor: 1700, minCreators: 3,
    openedDaysAgo: 35, closesIn: -30 * DAY, bids: [['milabrandt', 1.18]], offers: 9,
  },
  {
    brand: 'Maison Colette', title: 'Le trench, trois façons', type: 'product', platform: 'tiktok', market: 'FR',
    brief: 'One trench coat, three outfits, one take if you can manage it. We lend the coat for two weeks. The belt is the point: show what you do with it.',
    genres: ['fashion', 'beauty', 'lifestyle', 'travel'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(4_500), targetCpmMinor: 1100, maxCpmMinor: 1400, minCreators: 3,
    openedDaysAgo: 33, closesIn: -27 * DAY, offers: 4,
  },
  {
    brand: 'Nova Records', title: 'Kaltes Licht: pre-save push', type: 'music', platform: 'tiktok', market: 'DE',
    brief: 'The single "Kaltes Licht" is out in two weeks. Use the 20-second preview and point people to the pre-save link in your bio. Anything filmed in cold winter light fits.',
    genres: ['music', 'lifestyle', 'comedy'], minFollowers: 5_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(2_500), targetCpmMinor: 1200, maxCpmMinor: 1500, minCreators: 3,
    openedDaysAgo: 29, closesIn: -24 * DAY, bids: [['milabrandt', 1.2]], offers: 9,
  },
  {
    brand: 'Northwind Audio', title: 'Studio One: desk setup', type: 'product', platform: 'instagram', market: 'UK',
    brief: 'The Studio One headphones on your desk for a working day. Show the desk, what you listen to while you work, and how they feel at 5 pm.',
    genres: ['tech', 'music', 'lifestyle', 'comedy', 'fashion'], minFollowers: 15_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(5_000), targetCpmMinor: 1700, maxCpmMinor: 2000, minCreators: 3,
    openedDaysAgo: 27, closesIn: -21 * DAY, offers: 4,
  },
  {
    brand: 'Pixelforge Games', title: 'Pocket Raiders soft launch', type: 'app', platform: 'tiktok', market: 'US',
    brief: 'Pocket Raiders is in soft launch in the US. Play the first ten minutes on camera and say whether you would keep it on your phone. An honest "no" is fine if you say why.',
    genres: ['gaming', 'tech', 'comedy', 'music'], minFollowers: 20_000, minEngagementRate: 0.04,
    currency: 'USD', budgetMinor: eur(15_000), targetCpmMinor: 1600, maxCpmMinor: 2000, minCreators: 4,
    openedDaysAgo: 26, closesIn: -20 * DAY, offers: 6,
  },
  {
    brand: 'Finly', title: 'Payday, sorted', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'Show what happens in Finly on payday: rent, savings and spending money split automatically in the first minute. Use your own categories and blur what you need to.',
    genres: ['finance', 'tech', 'lifestyle'], minFollowers: 15_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(7_000), targetCpmMinor: 1700, maxCpmMinor: 2100, minCreators: 4,
    openedDaysAgo: 24, closesIn: -18 * DAY, bids: [['milabrandt', 0.9], ['timkeller', 1.0], ['pauladler', 1.1]], offers: 5,
  },
  {
    brand: 'Wanderly', title: 'Lisbon on a long weekend', type: 'app', platform: 'tiktok', market: 'UK',
    brief: 'Three days in Lisbon, planned in Wanderly. Flights are on us. Post the plan and one thing the app got right that you would not have found yourself.',
    genres: ['travel', 'lifestyle', 'food'], minFollowers: 15_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(4_000), targetCpmMinor: 1400, maxCpmMinor: 1700, minCreators: 3,
    openedDaysAgo: 22, closesIn: -15 * DAY, offers: 3,
  },
  {
    brand: 'Pixelforge Games', title: 'Emberfall closed beta', type: 'app', platform: 'tiktok', market: 'DE',
    brief: 'You get a closed-beta key for Emberfall and two for friends. Post a first-impressions video: what the combat feels like and whether co-op works with strangers. Bugs may be shown.',
    genres: ['gaming', 'tech', 'comedy'], minFollowers: 20_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(20_000), targetCpmMinor: 1300, maxCpmMinor: 1600, minCreators: 5,
    openedDaysAgo: 19, closesIn: -12 * DAY, offers: 7,
  },
  {
    brand: 'Petit Four', title: 'La boîte du dimanche', type: 'app', platform: 'instagram', market: 'FR',
    brief: 'The Sunday box: six pastries from the bakery nearest to you, ordered in the app. Share it with someone and film who takes which one.',
    genres: ['food', 'lifestyle', 'travel', 'music', 'fashion'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(2_500), targetCpmMinor: 1400, maxCpmMinor: 1700, minCreators: 2,
    openedDaysAgo: 16, closesIn: -10 * DAY, offers: 2,
  },
  {
    brand: 'Ember & Oak', title: 'Game day wings', type: 'product', platform: 'tiktok', market: 'US',
    brief: 'Wings for game day with the Ember & Oak original. Oven, grill or air fryer, your call. Say the heat level out of ten, honestly, with the first bite on camera.',
    genres: ['food', 'comedy', 'lifestyle'], minFollowers: 15_000, minEngagementRate: 0.04,
    currency: 'USD', budgetMinor: eur(8_000), targetCpmMinor: 1600, maxCpmMinor: 2000, minCreators: 4,
    openedDaysAgo: 15, closesIn: -9 * DAY, offers: 6,
  },
  {
    brand: 'Luma Beauty', title: 'Lip Oil Trio: pick your shade', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'Three shades of the new lip oil, one face. Try all three in daylight and tell people which one you would buy again. Swatches on the hand do not count.',
    genres: ['beauty', 'fashion', 'lifestyle'], minFollowers: 10_000, minEngagementRate: 0.03,
    currency: 'EUR', budgetMinor: eur(6_000), targetCpmMinor: 1500, maxCpmMinor: 1800, minCreators: 5,
    openedDaysAgo: 12, closesIn: -6 * DAY, bids: [['milabrandt', 0.97]], offers: 8,
  },
  {
    brand: 'Pulse', title: 'Run club starter pack', type: 'app', platform: 'instagram', market: 'US',
    brief: 'Take the Pulse couch-to-5k plan to a local run club and film your first session with them. Show the plan screen once and the people the rest of the time.',
    genres: ['fitness', 'lifestyle', 'travel', 'food'], minFollowers: 20_000, minEngagementRate: 0.03,
    currency: 'USD', budgetMinor: eur(12_000), targetCpmMinor: 2000, maxCpmMinor: 2400, minCreators: 5,
    openedDaysAgo: 11, closesIn: -4 * DAY, offers: 6,
  },
  {
    brand: 'Hafen Kaffee', title: 'Winterröstung', type: 'product', platform: 'tiktok', market: 'DE',
    brief: 'Our winter roast is back: darker, with a little cardamom. Make the coffee you drink when it is dark at four and show us where you drink it.',
    genres: ['food', 'lifestyle', 'beauty'], minFollowers: 8_000, minEngagementRate: 0.04,
    currency: 'EUR', budgetMinor: eur(4_000), targetCpmMinor: 1200, maxCpmMinor: 1500, minCreators: 4,
    openedDaysAgo: 9, closesIn: -3 * DAY, bids: [['milabrandt', 0.95]], offers: 7,
  },
];
