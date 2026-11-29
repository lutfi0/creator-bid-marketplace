import { followerTier, RISING_FOLLOWER_GROWTH, wholeUnits, type Currency } from '@bidbrief/domain';
import { createReport, type Client, type CreatorRow } from '@bidbrief/infra';
import { agree, createOffer, fairFee, type DirectOfferRow } from '../services/direct';

/**
 * Demo data for direct offers, the watchlist and its reports.
 *
 * Like the rest of the seed, nothing here is written around the rules. Offers are made and agreed
 * with the functions the app uses, the report is the one the scheduled job writes, and "rising" is
 * not a flag on a creator: it is what the rule reads from the twelve weeks of figures below.
 */

const DAY = 86_400;

/** Whose last twelve weeks point clearly up or down. Everyone else drifts a little either way. */
const RISING = ['theakoch', 'novakaya', 'zoe.petrakis', 'finnweber', 'priyanair', 'amaraokafor', 'benruiz', 'aylinyildiz', 'chloemartin'];
const FALLING = ['leonhart', 'jakefield', 'davidoss', 'harrywhitlock'];

const WATCHLISTS: Record<string, string[]> = {
  'Luma Beauty': ['milabrandt', 'theakoch', 'zoe.petrakis', 'sofiehahn', 'priyanair', 'lisastern', 'juliabeck'],
  'Nova Records': ['annawolf', 'novakaya', 'marconeri', 'benruiz', 'leonhart'],
  'Maison Colette': ['zoe.petrakis', 'lisastern', 'camilleroy', 'siennamoore'],
  Finly: ['timkeller', 'pauladler'],
  'Pixelforge Games': ['finnweber', 'lukasbauer'],
};

interface OfferSeed {
  brand: string;
  creator: string;
  title: string;
  brief: string;
  /** The fee as a multiple of the creator's fair fee. */
  factor: number;
  sentDaysAgo: number;
  /** Days from now until the answer-by date. Negative: it has passed. */
  answerInDays: number;
  outcome:
    | { kind: 'sent' }
    | { kind: 'countered'; factor: number; note: string; daysAgo: number }
    | { kind: 'accepted'; daysAgo: number }
    | { kind: 'declined'; reason: string; daysAgo: number }
    | { kind: 'expired' };
}

const OFFERS: OfferSeed[] = [
  {
    brand: 'Luma Beauty',
    creator: 'milabrandt',
    title: 'Barrier Cream: three weeks, one honest verdict',
    brief:
      'Mila, your routine videos are the ones our customers send us. We would like one TikTok from you after three weeks with the Barrier Cream: what changed, what did not, and whether you would buy it again. No script, no claims we give you. If the verdict is mixed, say so.',
    factor: 1.05,
    sentDaysAgo: 1,
    answerInDays: 6,
    outcome: { kind: 'sent' },
  },
  {
    brand: 'Luma Beauty',
    creator: 'zoe.petrakis',
    title: 'Glow Renew, worn with a full look',
    brief:
      'One TikTok in your usual get-ready format, with the Glow Renew Serum as the skin step before makeup. We are asking you directly because your audience asks you about skin under makeup in every comment section. Show the finish in daylight.',
    factor: 1.0,
    sentDaysAgo: 2,
    answerInDays: 5,
    outcome: { kind: 'sent' },
  },
  {
    brand: 'Maison Colette',
    creator: 'lisastern',
    title: 'The wool coat, styled for a week of rain',
    brief:
      'Lisa, one TikTok with the Colette wool coat in real weather: the commute, the bike, the wet evening. We would rather see it lived in than photographed. Keep the coat; tell us what you would change about it.',
    factor: 0.9,
    sentDaysAgo: 3,
    answerInDays: 4,
    outcome: { kind: 'countered', factor: 1.15, note: 'Happy to do it. Shooting outdoors over a week takes me three sessions, not one, so this is the fee that makes it work.', daysAgo: 1 },
  },
  {
    brand: 'Nova Records',
    creator: 'annawolf',
    title: 'Studio day: "Far From Home", stripped back',
    brief:
      'Anna, we would like one Reel of you playing the chorus of "Far From Home" your way, filmed where you usually record. No backing track, no edit beyond your own. Tag the artist and use the official sound for the outro.',
    factor: 1.0,
    sentDaysAgo: 8,
    answerInDays: -1,
    outcome: { kind: 'accepted', daysAgo: 6 },
  },
  {
    brand: 'Finly',
    creator: 'pauladler',
    title: 'Your first month with Finly, numbers on screen',
    brief:
      'Paul, one TikTok that shows a real month in the Finly app: the goal you set, what you actually saved, and the feature you turned off. Your audience trusts you with numbers, which is why we are not opening this to everyone.',
    factor: 0.8,
    sentDaysAgo: 12,
    answerInDays: -5,
    outcome: { kind: 'declined', reason: 'I already work with another budgeting app until the end of the year. Ask me again in January.', daysAgo: 9 },
  },
  {
    brand: 'Maison Colette',
    creator: 'camilleroy',
    title: 'Atelier visit in Lyon',
    brief:
      'Camille, come to the atelier in Lyon for a morning and film what you find interesting: the cutting table, the fittings, the rail of samples. One TikTok, your edit. Travel is on us.',
    factor: 0.95,
    sentDaysAgo: 11,
    answerInDays: -4,
    outcome: { kind: 'expired' },
  },
];

export interface DirectSeedSummary {
  snapshots: number;
  followed: number;
  directOffers: number;
  directDeals: number;
  reports: number;
}

export async function seedDirect(client: Client, feeBps: number, now: number): Promise<DirectSeedSummary> {
  const summary: DirectSeedSummary = { snapshots: 0, followed: 0, directOffers: 0, directDeals: 0, reports: 0 };
  const creators = (await client.query<CreatorRow>('SELECT * FROM creators')).rows;
  const byHandle = new Map(creators.map((creator) => [creator.handle, creator]));
  const brands = new Map((await client.query<{ id: string; name: string; country: string }>('SELECT id, name, country FROM advertisers')).rows.map((row) => [row.name, row]));
  const at = (secondsAgo: number): Date => new Date(now - secondsAgo * 1000);

  /* Twelve weeks of figures per creator, ending at what they have today. */
  for (const creator of creators) {
    const points = history(creator);
    const values: unknown[] = [];
    const rows = points.map((point, index) => {
      values.push(creator.id, point.weeksAgo * 7, point.followers, point.avgViews, point.engagementRate);
      const base = index * 5;
      return `($${base + 1}, current_date - $${base + 2}::int, $${base + 3}, $${base + 4}, $${base + 5})`;
    });
    await client.query(
      `INSERT INTO creator_snapshots (creator_id, taken_on, followers, avg_views, engagement_rate) VALUES ${rows.join(', ')}
       ON CONFLICT (creator_id, taken_on) DO NOTHING`,
      values,
    );
    summary.snapshots += points.length;
  }

  /* Who follows whom. */
  for (const [brandName, handles] of Object.entries(WATCHLISTS)) {
    const brand = brands.get(brandName);
    if (!brand) continue;
    for (const [index, handle] of handles.entries()) {
      const creator = byHandle.get(handle);
      if (!creator) continue;
      await client.query('INSERT INTO watchlist (advertiser_id, creator_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [
        brand.id,
        creator.id,
        at((20 - index * 2) * DAY),
      ]);
      summary.followed += 1;
    }
  }

  /* Direct offers in every state a tester should be able to find. */
  for (const seed of OFFERS) {
    const brand = brands.get(seed.brand);
    const creator = byHandle.get(seed.creator);
    if (!brand || !creator) continue;
    const currency: Currency = brand.country === 'US' ? 'USD' : 'EUR';
    const fair = fairFee(creator, currency, feeBps);
    if (fair.suggestedMinor <= 0) continue;
    const feeMinor = Math.max(100, wholeUnits(fair.suggestedMinor * seed.factor));

    // Made with the app's own function, then moved back in time.
    const offer = await createOffer(client, brand.id, creator, { creatorId: creator.id, title: seed.title, brief: seed.brief, type: seed.brand === 'Finly' ? 'app' : seed.brand === 'Nova Records' ? 'music' : 'product', currency, feeMinor, answerInSeconds: 3600 }, feeBps);
    const sentAt = at(seed.sentDaysAgo * DAY);
    const answerBy = new Date(now + seed.answerInDays * DAY * 1000);
    const dated = (await client.query<DirectOfferRow>('UPDATE direct_offers SET created_at = $2, answer_by = $3 WHERE id = $1 RETURNING *', [offer.id, sentAt, answerBy])).rows[0] as DirectOfferRow;
    summary.directOffers += 1;

    const outcome = seed.outcome;
    if (outcome.kind === 'countered') {
      await client.query(`UPDATE direct_offers SET status = 'countered', counter_minor = $2, counter_note = $3, countered_at = $4 WHERE id = $1`, [
        offer.id,
        wholeUnits(fair.suggestedMinor * outcome.factor),
        outcome.note,
        at(outcome.daysAgo * DAY),
      ]);
    } else if (outcome.kind === 'accepted') {
      await agree(client, dated, feeMinor, at(outcome.daysAgo * DAY));
      summary.directDeals += 1;
    } else if (outcome.kind === 'declined') {
      await client.query(`UPDATE direct_offers SET status = 'declined', declined_by = 'creator', decline_reason = $2, decided_at = $3 WHERE id = $1`, [
        offer.id,
        outcome.reason,
        at(outcome.daysAgo * DAY),
      ]);
    } else if (outcome.kind === 'expired') {
      await client.query(`UPDATE direct_offers SET status = 'expired', decided_at = $2 WHERE id = $1`, [offer.id, answerBy]);
    }
  }

  /* The report the scheduled job would have written two days ago, for every brand that follows someone. */
  for (const brandName of Object.keys(WATCHLISTS)) {
    const brand = brands.get(brandName);
    if (!brand) continue;
    const report = await createReport(client, brand.id, 'scheduled');
    await client.query('UPDATE brand_reports SET created_at = $2 WHERE id = $1', [report.id, at(2 * DAY)]);
    summary.reports += 1;
  }

  return summary;
}

interface Point {
  weeksAgo: number;
  followers: number;
  avgViews: number;
  engagementRate: number;
}

/**
 * Thirteen weekly points, the last one equal to the creator's figures today. Each earlier point
 * is worked out backwards from a weekly growth rate, with a little noise on the views, so the
 * history always ends exactly where the profile is.
 */
function history(creator: CreatorRow): Point[] {
  const random = generator(creator.handle);
  const threshold = RISING_FOLLOWER_GROWTH[followerTier(creator.followers).id];

  let followersWeekly: number;
  let viewsWeekly: number;
  if (RISING.includes(creator.handle)) {
    // Comfortably past the tier's four-week threshold, with views growing faster than followers.
    followersWeekly = (1 + threshold * (1.2 + random() * 0.4)) ** 0.25 - 1;
    viewsWeekly = (1.14 + random() * 0.07) ** 0.25 - 1;
  } else if (FALLING.includes(creator.handle)) {
    followersWeekly = -(0.008 + random() * 0.008);
    viewsWeekly = -(0.02 + random() * 0.02);
  } else {
    followersWeekly = -0.002 + random() * 0.006;
    viewsWeekly = -0.008 + random() * 0.016;
  }

  const points: Point[] = [];
  for (let weeksAgo = 12; weeksAgo >= 0; weeksAgo -= 1) {
    const noise = weeksAgo === 0 ? 1 : 1 + (random() - 0.5) * 0.03;
    points.push({
      weeksAgo,
      followers: Math.max(0, Math.round(creator.followers / (1 + followersWeekly) ** weeksAgo)),
      avgViews: Math.max(0, Math.round((creator.avg_views / (1 + viewsWeekly) ** weeksAgo) * noise)),
      engagementRate: weeksAgo === 0 ? creator.engagement_rate : clampRate(creator.engagement_rate + (random() - 0.5) * 0.006),
    });
  }
  return points;
}

const clampRate = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;

/** A small deterministic random number generator (mulberry32), seeded from a text. */
function generator(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
