import {
  benchmarkCpmMinor,
  costMinor,
  creatorValue,
  match,
  MIN_BID_MINOR,
  quote,
  type CampaignTerms,
  type CampaignType,
  type Currency,
  type Market,
  type Platform,
} from '@bidbrief/domain';
import {
  enqueue,
  recordClose,
  reserveTransaction,
  toProfile,
  type BidRow,
  type CampaignRow,
  type Client,
  type CreatorRow,
  type Queryable,
} from '@bidbrief/infra';
import { conflict, invalid } from '../errors';

/**
 * Direct offers: a brand that already knows who it wants makes an offer to that one creator.
 *
 * The creator may accept, decline, or counter once. When the two agree, the deal becomes a private
 * campaign that is created already closed, with that creator's single accepted bid, a budget of
 * exactly what the brand pays, and the same two ledger entries as any campaign. From there the
 * pages and jobs that handle accepted offers, earnings and delivery treat it like every other one.
 *
 * DEMO SHORTCUT, on purpose: the brand is not taken through a checkout when a direct deal is
 * agreed. The budget is reserved in the ledger at acceptance, as it is for a seeded campaign. In
 * production the acceptance would create a payment that has to succeed before the deal is final.
 * The brand's confirmation says so, and so does the server's start-up log.
 */

export interface DirectOfferRow {
  id: string;
  advertiser_id: string;
  creator_id: string;
  title: string;
  brief: string;
  type: CampaignType;
  platform: Platform;
  market: Market;
  currency: Currency;
  fee_minor: number;
  fee_bps: number;
  counter_minor: number | null;
  counter_note: string | null;
  countered_at: Date | null;
  status: 'sent' | 'countered' | 'accepted' | 'declined' | 'expired' | 'withdrawn';
  declined_by: 'creator' | 'brand' | null;
  decline_reason: string | null;
  agreed_minor: number | null;
  campaign_id: string | null;
  answer_by: Date;
  created_at: Date;
  decided_at: Date | null;
}

export type DirectOfferWithParties = DirectOfferRow & {
  advertiser_name: string;
  advertiser_logo_url: string | null;
  creator_handle: string;
  creator_name: string;
  creator_avatar_url: string | null;
  creator_followers: number;
  /** True while the answer-by date has not passed, by the database clock. */
  answerable: boolean;
};

const WITH_PARTIES = `
  SELECT d.*, a.name AS advertiser_name, a.logo_url AS advertiser_logo_url,
         c.handle AS creator_handle, c.display_name AS creator_name, c.avatar_url AS creator_avatar_url,
         c.followers AS creator_followers, (d.answer_by > now()) AS answerable
    FROM direct_offers d
    JOIN advertisers a ON a.id = d.advertiser_id
    JOIN creators c ON c.id = d.creator_id`;

export async function listForAdvertiser(db: Queryable, advertiserId: string): Promise<DirectOfferWithParties[]> {
  return (await db.query<DirectOfferWithParties>(`${WITH_PARTIES} WHERE d.advertiser_id = $1 ORDER BY d.created_at DESC`, [advertiserId])).rows;
}

export async function listForCreator(db: Queryable, creatorId: string): Promise<DirectOfferWithParties[]> {
  // An offer the brand took back before it was answered is not the creator's business any more.
  return (
    await db.query<DirectOfferWithParties>(`${WITH_PARTIES} WHERE d.creator_id = $1 AND d.status <> 'withdrawn' ORDER BY d.created_at DESC`, [creatorId])
  ).rows;
}

export async function getOffer(db: Queryable, offerId: string): Promise<DirectOfferWithParties | null> {
  return (await db.query<DirectOfferWithParties>(`${WITH_PARTIES} WHERE d.id = $1`, [offerId])).rows[0] ?? null;
}

/** Locks one offer for a decision, so two answers at the same moment cannot both count. */
async function lockOffer(client: Client, offerId: string): Promise<DirectOfferWithParties | null> {
  const { rows } = await client.query<DirectOfferWithParties>(`${WITH_PARTIES} WHERE d.id = $1 FOR UPDATE OF d`, [offerId]);
  return rows[0] ?? null;
}

/* ---------- What a fair fee would be ---------- */

/**
 * The terms a direct deal is priced against: the creator's own platform and main audience, at the
 * platform's benchmark cost per 1,000 views. There is no budget and no competition, so those two
 * limits are set where they cannot bind.
 */
export function directTerms(creator: Pick<CreatorRow, 'platform' | 'audience_country'>, currency: Currency, feeBps: number): CampaignTerms {
  const benchmark = benchmarkCpmMinor(creator.platform, creator.audience_country, currency);
  return {
    platform: creator.platform,
    market: creator.audience_country,
    genres: [],
    minFollowers: 0,
    minEngagementRate: 0,
    currency,
    budgetMinor: Number.MAX_SAFE_INTEGER,
    targetCpmMinor: benchmark,
    maxCpmMinor: Math.round(benchmark * 1.2),
    minCreators: 1,
    feeBps,
  };
}

/** The same quote a campaign would give this creator, at the benchmark price, with its working. */
export function fairFee(creator: CreatorRow, currency: Currency, feeBps: number) {
  const terms = directTerms(creator, currency, feeBps);
  const q = quote(terms, toProfile(creator));
  return {
    currency,
    market: creator.audience_country,
    platform: creator.platform,
    feeBps,
    benchmarkCpmMinor: terms.targetCpmMinor,
    expectedViews: q.expectedViews,
    qualityFactor: q.qualityFactor,
    tierMedianEngagement: q.tierMedianEngagement,
    suggestedMinor: q.suggestedMinor,
    rangeLowMinor: q.rangeLowMinor,
    rangeHighMinor: q.rangeHighMinor,
    /** What the brand would pay at the suggested fee, platform fee included. */
    suggestedCostMinor: costMinor(q.suggestedMinor, feeBps),
  };
}

/* ---------- The offer and its answers ---------- */

export interface DirectOfferInput {
  creatorId: string;
  title: string;
  brief: string;
  type: CampaignType;
  currency: Currency;
  feeMinor: number;
  /** How long the creator has to answer, in seconds, by the database clock. */
  answerInSeconds: number;
}

export async function createOffer(
  client: Client,
  advertiserId: string,
  creator: CreatorRow,
  input: DirectOfferInput,
  feeBps: number,
): Promise<DirectOfferRow> {
  if (input.feeMinor < MIN_BID_MINOR) throw invalid('fee_too_low', 'The fee is below the smallest amount the marketplace accepts.');
  if (creatorValue(toProfile(creator)).expectedViews <= 0) {
    throw invalid('no_views', 'This creator has no views on record yet, so an offer cannot be priced or booked.');
  }
  assertBookable(creator, input.feeMinor, feeBps);
  // One open conversation per pair. A second offer would make it unclear which one a reply answers.
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`direct:${advertiserId}:${creator.id}`]);
  const open = await client.query(
    `SELECT 1 FROM direct_offers WHERE advertiser_id = $1 AND creator_id = $2 AND status IN ('sent', 'countered') AND answer_by > now()`,
    [advertiserId, creator.id],
  );
  if ((open.rowCount ?? 0) > 0) {
    throw conflict('offer_open', 'You already have an open offer with this creator. Wait for the answer, or withdraw it first.');
  }

  const { rows } = await client.query<DirectOfferRow>(
    `INSERT INTO direct_offers (advertiser_id, creator_id, title, brief, type, platform, market, currency, fee_minor, fee_bps, answer_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now() + make_interval(secs => $11::int))
     RETURNING *`,
    [advertiserId, creator.id, input.title, input.brief, input.type, creator.platform, creator.audience_country, input.currency, input.feeMinor, feeBps, input.answerInSeconds],
  );
  return rows[0] as DirectOfferRow;
}

/**
 * A deal is stored with the price per 1,000 views it comes to, in a 32-bit column. A fee that is
 * absurd for the creator's reach would not fit, and is a typing mistake in any case.
 */
function assertBookable(creator: CreatorRow, amountMinor: number, feeBps: number): void {
  const value = creatorValue(toProfile(creator));
  const cpm = (costMinor(amountMinor, feeBps) * 1000) / (Math.max(1, value.expectedViews) * value.qualityFactor);
  if (cpm > 1_000_000_00) {
    throw invalid('fee_too_high', 'This fee is far beyond anything the reach of this creator could justify. Check the amount.');
  }
}

/** The offer, locked, if `side` may still answer it. Throws what the person should read otherwise. */
async function answerable(
  client: Client,
  offerId: string,
  side: { advertiserId: string } | { creatorId: string },
  expected: DirectOfferRow['status'],
): Promise<DirectOfferWithParties> {
  const offer = await lockOffer(client, offerId);
  const own = offer && ('advertiserId' in side ? offer.advertiser_id === side.advertiserId : offer.creator_id === side.creatorId);
  // Somebody else's offer is reported as missing, so ids cannot be used to look around.
  if (!offer || !own) throw new NotFound();
  if (offer.status !== expected) {
    throw conflict('offer_not_open', `This offer is ${STATUS_WORD[offer.status]}, so it can no longer be changed.`, { status: offer.status });
  }
  if (!offer.answerable) throw conflict('offer_expired', 'The answer-by date of this offer has passed.');
  return offer;
}

export class NotFound extends Error {}

const STATUS_WORD: Record<DirectOfferRow['status'], string> = {
  sent: 'waiting for the creator',
  countered: 'waiting for the brand',
  accepted: 'already accepted',
  declined: 'already declined',
  expired: 'expired',
  withdrawn: 'withdrawn',
};

/** The creator takes the brand's fee as it is. */
export async function acceptByCreator(client: Client, offerId: string, creatorId: string): Promise<DirectOfferRow> {
  const offer = await answerable(client, offerId, { creatorId }, 'sent');
  return agree(client, offer, offer.fee_minor);
}

/** The brand takes the creator's counter. */
export async function acceptCounter(client: Client, offerId: string, advertiserId: string): Promise<DirectOfferRow> {
  const offer = await answerable(client, offerId, { advertiserId }, 'countered');
  return agree(client, offer, offer.counter_minor as number);
}

/** The creator names another fee. Allowed once: after it, the offer waits for the brand. */
export async function counter(client: Client, offerId: string, creatorId: string, amountMinor: number, note: string | null): Promise<DirectOfferRow> {
  const offer = await answerable(client, offerId, { creatorId }, 'sent');
  if (offer.counter_minor !== null) throw conflict('already_countered', 'You have already countered this offer once.');
  if (amountMinor < MIN_BID_MINOR) throw invalid('fee_too_low', 'The fee is below the smallest amount the marketplace accepts.');
  if (amountMinor === offer.fee_minor) throw invalid('same_fee', 'That is the fee you were offered. Accept the offer, or name another fee.');
  const creator = (await client.query<CreatorRow>('SELECT * FROM creators WHERE id = $1', [creatorId])).rows[0] as CreatorRow;
  assertBookable(creator, amountMinor, offer.fee_bps);
  const { rows } = await client.query<DirectOfferRow>(
    `UPDATE direct_offers SET status = 'countered', counter_minor = $2, counter_note = $3, countered_at = now() WHERE id = $1 RETURNING *`,
    [offer.id, amountMinor, note],
  );
  return rows[0] as DirectOfferRow;
}

export async function declineByCreator(client: Client, offerId: string, creatorId: string, reason: string | null): Promise<DirectOfferRow> {
  const offer = await answerable(client, offerId, { creatorId }, 'sent');
  return close(client, offer.id, 'declined', 'creator', reason);
}

export async function declineCounter(client: Client, offerId: string, advertiserId: string, reason: string | null): Promise<DirectOfferRow> {
  const offer = await answerable(client, offerId, { advertiserId }, 'countered');
  return close(client, offer.id, 'declined', 'brand', reason);
}

/** The brand takes an offer back before the creator has answered it. */
export async function withdraw(client: Client, offerId: string, advertiserId: string): Promise<DirectOfferRow> {
  const offer = await answerable(client, offerId, { advertiserId }, 'sent');
  return close(client, offer.id, 'withdrawn', null, null);
}

async function close(
  client: Client,
  offerId: string,
  status: 'declined' | 'withdrawn',
  by: 'creator' | 'brand' | null,
  reason: string | null,
): Promise<DirectOfferRow> {
  const { rows } = await client.query<DirectOfferRow>(
    `UPDATE direct_offers SET status = $2, declined_by = $3, decline_reason = $4, decided_at = now() WHERE id = $1 RETURNING *`,
    [offerId, status, by, reason],
  );
  return rows[0] as DirectOfferRow;
}

/**
 * Both sides agree on `amountMinor`: the private campaign is written, closed, and booked.
 *
 * It goes through `recordClose`, the function that closes every campaign, with one bid that the
 * terms are built to accept. So an agreed deal produces the same rows as a campaign that one
 * creator was accepted on: nothing downstream needs to know the difference.
 */
export async function agree(
  client: Client,
  offer: DirectOfferRow,
  amountMinor: number,
  at?: Date,
): Promise<DirectOfferRow> {
  const creator = (await client.query<CreatorRow>('SELECT * FROM creators WHERE id = $1', [offer.creator_id])).rows[0] as CreatorRow;
  const profile = toProfile(creator);
  // The deal is for the audience the offer was made for, even if the profile has changed since.
  const value = creatorValue({ ...profile, platform: offer.platform, audienceCountry: offer.market });
  const expectedViews = Math.max(1, value.expectedViews);
  const cost = costMinor(amountMinor, offer.fee_bps);
  // The price per 1,000 views this deal comes to. It is both the target and the limit: there is
  // nobody to compare with.
  const cpm = Math.ceil((cost * 1000) / (expectedViews * value.qualityFactor)) + 1;
  const when = at ?? null;

  const inserted = await client.query<CampaignRow>(
    `INSERT INTO campaigns (advertiser_id, title, brief, type, platform, market, genres, min_followers, min_engagement_rate,
                            currency, budget_minor, target_cpm_minor, max_cpm_minor, min_creators, fee_bps,
                            bidding_deadline, status, visibility, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, '{}', 0, 0, $7, $8, $9, $9, 1, $10,
             coalesce($11::timestamptz, now()), 'open', 'private', coalesce($12::timestamptz, now()))
     RETURNING *`,
    [offer.advertiser_id, offer.title, offer.brief, offer.type, offer.platform, offer.market, offer.currency, cost, cpm, offer.fee_bps, when, offer.created_at],
  );
  const campaign = inserted.rows[0] as CampaignRow;

  await enqueue(
    client,
    campaign.id,
    'reserve',
    reserveTransaction({ id: campaign.id, advertiserId: offer.advertiser_id, currency: offer.currency, budgetMinor: cost }),
  );
  // The ledger is sent to in the order rows were created. Both rows are written in this one
  // transaction and would share its timestamp, so the reservation is put a moment earlier.
  await client.query(
    `UPDATE ledger_outbox SET created_at = coalesce($2::timestamptz, now()) - interval '1 second' WHERE campaign_id = $1 AND kind = 'reserve'`,
    [campaign.id, when],
  );

  // Like every accepted offer, this one was made before its campaign closed: a moment before.
  const score = match({ ...directTerms(creator, offer.currency, offer.fee_bps), platform: offer.platform, market: offer.market }, profile).score;
  const { rows: bids } = await client.query<BidRow>(
    `INSERT INTO bids (campaign_id, creator_id, amount_minor, expected_views, quality_factor, match_score, placed_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()) - interval '1 second',
             coalesce($7::timestamptz, now()) - interval '1 second')
     RETURNING *`,
    [campaign.id, offer.creator_id, amountMinor, expectedViews, value.qualityFactor, score, when],
  );

  const result = await recordClose(client, campaign, bids, at);
  if (result.winners !== 1 || result.refundMinor !== 0) {
    // Cannot happen with terms built as above. If it ever does, nothing is written.
    throw new Error(`direct offer ${offer.id}: the agreed deal did not close as one accepted bid`);
  }
  if (at) await client.query(`UPDATE ledger_outbox SET created_at = $2 WHERE campaign_id = $1 AND kind = 'settle'`, [campaign.id, at]);

  const { rows } = await client.query<DirectOfferRow>(
    `UPDATE direct_offers SET status = 'accepted', agreed_minor = $2, campaign_id = $3, decided_at = coalesce($4::timestamptz, now())
      WHERE id = $1 RETURNING *`,
    [offer.id, amountMinor, campaign.id, when],
  );
  return rows[0] as DirectOfferRow;
}

/* ---------- What each side may see ---------- */

export function brandOfferView(offer: DirectOfferWithParties) {
  return {
    id: offer.id,
    creator: {
      id: offer.creator_id,
      handle: offer.creator_handle,
      displayName: offer.creator_name,
      avatarUrl: offer.creator_avatar_url,
      followers: offer.creator_followers,
    },
    title: offer.title,
    brief: offer.brief,
    type: offer.type,
    platform: offer.platform,
    market: offer.market,
    currency: offer.currency,
    feeMinor: offer.fee_minor,
    feeBps: offer.fee_bps,
    /** What the brand pays for the fee it offered, platform fee included. */
    costMinor: costMinor(offer.fee_minor, offer.fee_bps),
    counterMinor: offer.counter_minor,
    counterCostMinor: offer.counter_minor === null ? null : costMinor(offer.counter_minor, offer.fee_bps),
    counterNote: offer.counter_note,
    counteredAt: offer.countered_at,
    status: effectiveStatus(offer),
    declinedBy: offer.declined_by,
    declineReason: offer.decline_reason,
    agreedMinor: offer.agreed_minor,
    agreedCostMinor: offer.agreed_minor === null ? null : costMinor(offer.agreed_minor, offer.fee_bps),
    campaignId: offer.campaign_id,
    answerBy: offer.answer_by,
    createdAt: offer.created_at,
    decidedAt: offer.decided_at,
  };
}

/** A creator's view. It has the fee they would receive and never what the brand pays on top. */
export function creatorOfferView(offer: DirectOfferWithParties, guide: ReturnType<typeof fairFee> | null) {
  return {
    id: offer.id,
    advertiser: { id: offer.advertiser_id, name: offer.advertiser_name, logoUrl: offer.advertiser_logo_url },
    title: offer.title,
    brief: offer.brief,
    type: offer.type,
    platform: offer.platform,
    market: offer.market,
    currency: offer.currency,
    feeMinor: offer.fee_minor,
    counterMinor: offer.counter_minor,
    counterNote: offer.counter_note,
    counteredAt: offer.countered_at,
    status: effectiveStatus(offer),
    declinedBy: offer.declined_by,
    declineReason: offer.decline_reason,
    agreedMinor: offer.agreed_minor,
    campaignId: offer.campaign_id,
    answerBy: offer.answer_by,
    createdAt: offer.created_at,
    decidedAt: offer.decided_at,
    /** What a campaign at the usual price would suggest to this creator: a yardstick for the fee. */
    guide: guide && {
      suggestedMinor: guide.suggestedMinor,
      rangeLowMinor: guide.rangeLowMinor,
      rangeHighMinor: guide.rangeHighMinor,
      expectedViews: guide.expectedViews,
      benchmarkCpmMinor: guide.benchmarkCpmMinor,
    },
  };
}

/**
 * Between the answer-by date and the next run of the scheduled job an offer is still stored as
 * open. It is shown as expired from the moment the date passes: nobody can answer it any more.
 */
function effectiveStatus(offer: DirectOfferWithParties): DirectOfferRow['status'] {
  return (offer.status === 'sent' || offer.status === 'countered') && !offer.answerable ? 'expired' : offer.status;
}
