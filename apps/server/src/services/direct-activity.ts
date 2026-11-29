import type { Queryable } from '@bidbrief/infra';

/**
 * What direct offers and reports add to each side's activity list. Like the rest of that list,
 * nothing is stored for it: the entries are read from the state of the offers on request.
 */

/** An entry for a creator. It has the fields every creator entry has, so one list can hold both. */
export interface CreatorDirectActivity {
  kind: 'direct_offer' | 'direct_counter_declined';
  at: Date;
  /** The offer's id. Direct entries have no campaign until the deal is agreed. */
  campaignId: string;
  offerId: string;
  title: string;
  advertiserId: string;
  advertiserName: string;
  currency: string;
  amountMinor: number;
  deadline: Date;
  [key: string]: unknown;
}

export async function creatorDirectActivity(db: Queryable, creatorId: string): Promise<CreatorDirectActivity[]> {
  const { rows } = await db.query<{
    id: string;
    status: string;
    title: string;
    advertiser_id: string;
    advertiser_name: string;
    currency: string;
    fee_minor: number;
    counter_minor: number | null;
    answer_by: Date;
    created_at: Date;
    decided_at: Date | null;
  }>(
    `SELECT d.id, d.status, d.title, d.advertiser_id, a.name AS advertiser_name, d.currency, d.fee_minor, d.counter_minor,
            d.answer_by, d.created_at, d.decided_at
       FROM direct_offers d JOIN advertisers a ON a.id = d.advertiser_id
      WHERE d.creator_id = $1
        AND ((d.status = 'sent' AND d.answer_by > now()) OR (d.status = 'declined' AND d.declined_by = 'brand'))
      ORDER BY d.created_at DESC LIMIT 20`,
    [creatorId],
  );
  return rows.map((row) => ({
    kind: row.status === 'sent' ? 'direct_offer' : 'direct_counter_declined',
    at: row.status === 'sent' ? row.created_at : (row.decided_at ?? row.created_at),
    campaignId: row.id,
    offerId: row.id,
    title: row.title,
    advertiserId: row.advertiser_id,
    advertiserName: row.advertiser_name,
    currency: row.currency,
    amountMinor: row.status === 'sent' ? row.fee_minor : (row.counter_minor ?? row.fee_minor),
    deadline: row.answer_by,
  }));
}

/** An entry for a brand, in the shape of the rows the brand's activity list is built from. */
export interface AdvertiserExtraActivity {
  kind: 'direct_countered' | 'direct_accepted' | 'direct_declined' | 'direct_expired' | 'report_ready';
  at: Date;
  /** The offer's or the report's id. */
  campaignId: string;
  title: string;
  currency: string;
  count: number | null;
  winners: number | null;
  spentMinor: number | null;
  handle: string | null;
  url: string | null;
  deadline: Date;
}

export async function advertiserExtraActivity(db: Queryable, advertiserId: string): Promise<AdvertiserExtraActivity[]> {
  const offers = await db.query<{
    id: string;
    kind: AdvertiserExtraActivity['kind'];
    at: Date;
    title: string;
    currency: string;
    amount: number | null;
    handle: string;
    answer_by: Date;
  }>(
    `SELECT d.id, d.title, d.currency, c.handle, d.answer_by,
            CASE WHEN d.status = 'countered' AND d.answer_by > now() THEN 'direct_countered'
                 WHEN d.status = 'accepted' THEN 'direct_accepted'
                 WHEN d.status = 'declined' THEN 'direct_declined'
                 ELSE 'direct_expired' END AS kind,
            CASE WHEN d.status = 'countered' AND d.answer_by > now() THEN d.countered_at
                 WHEN d.status IN ('accepted', 'declined') THEN d.decided_at
                 ELSE d.answer_by END AS at,
            CASE WHEN d.status = 'accepted' THEN d.agreed_minor ELSE coalesce(d.counter_minor, d.fee_minor) END AS amount
       FROM direct_offers d JOIN creators c ON c.id = d.creator_id
      WHERE d.advertiser_id = $1
        AND ((d.status = 'countered' AND d.answer_by > now())
          -- The brand's own acceptance of a counter is not news to the brand.
          OR (d.status = 'accepted' AND d.counter_minor IS NULL)
          OR (d.status = 'declined' AND d.declined_by = 'creator')
          OR d.status = 'expired'
          OR (d.status IN ('sent', 'countered') AND d.answer_by <= now()))
      ORDER BY 6 DESC LIMIT 20`,
    [advertiserId],
  );
  const reports = await db.query<{ id: string; created_at: Date; headline: string; followed: number }>(
    `SELECT id, created_at, content->>'headline' AS headline, jsonb_array_length(content->'watchlist') AS followed
       FROM brand_reports WHERE advertiser_id = $1 ORDER BY created_at DESC LIMIT 3`,
    [advertiserId],
  );
  return [
    ...offers.rows.map((row) => ({
      kind: row.kind,
      at: row.at,
      campaignId: row.id,
      title: row.title,
      currency: row.currency,
      count: null,
      winners: null,
      spentMinor: row.amount,
      handle: row.handle,
      url: null,
      deadline: row.answer_by,
    })),
    ...reports.rows.map((row) => ({
      kind: 'report_ready' as const,
      at: row.created_at,
      campaignId: row.id,
      title: row.headline,
      currency: 'EUR',
      count: row.followed,
      winners: null,
      spentMinor: null,
      handle: null,
      url: null,
      deadline: row.created_at,
    })),
  ];
}

/** The ids of a brand's private campaigns: the ones that stand behind an agreed direct offer. */
export async function privateCampaignIds(db: Queryable, advertiserId: string): Promise<Set<string>> {
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM campaigns WHERE advertiser_id = $1 AND visibility = 'private'`, [advertiserId]);
  return new Set(rows.map((row) => row.id));
}
