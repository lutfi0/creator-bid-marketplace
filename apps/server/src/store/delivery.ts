import type { DeliveryEventKind } from '@bidbrief/domain';
import type { BidRow, Client, Queryable } from '@bidbrief/infra';

/** SQL for the delivery of an accepted offer: its files, its log and its stage. No rules here. */

export interface DeliveryBid extends BidRow {
  creator_handle: string;
  creator_name: string;
  campaign_title: string;
  campaign_platform: 'tiktok' | 'instagram';
  campaign_currency: 'EUR' | 'USD';
  campaign_closed_at: Date | null;
  advertiser_id: string;
  advertiser_name: string;
}

const DELIVERY_BID = `
  SELECT b.*, cr.handle AS creator_handle, cr.display_name AS creator_name,
         c.title AS campaign_title, c.platform AS campaign_platform, c.currency AS campaign_currency,
         c.closed_at AS campaign_closed_at, c.advertiser_id, a.name AS advertiser_name
    FROM bids b
    JOIN creators cr ON cr.id = b.creator_id
    JOIN campaigns c ON c.id = b.campaign_id
    JOIN advertisers a ON a.id = c.advertiser_id`;

/** The accepted offer of one creator on one campaign. `lock` holds it for the rest of the transaction. */
export async function getDeliveryBid(
  db: Queryable,
  where: { campaignId: string; creatorId: string } | { campaignId: string; bidId: string },
  lock = false,
): Promise<DeliveryBid | null> {
  const byCreator = 'creatorId' in where;
  const { rows } = await db.query<DeliveryBid>(
    `${DELIVERY_BID}
      WHERE b.campaign_id = $1 AND ${byCreator ? 'b.creator_id' : 'b.id'} = $2 AND b.status = 'won'
      ${lock ? 'FOR UPDATE OF b' : ''}`,
    [where.campaignId, byCreator ? where.creatorId : where.bidId],
  );
  return rows[0] ?? null;
}

export interface DeliveryFileRow {
  id: string;
  bid_id: string;
  version: number;
  stored_name: string;
  original_name: string;
  content_type: string;
  size_bytes: number;
  created_at: Date;
}

export async function listDeliveryFiles(db: Queryable, bidId: string): Promise<DeliveryFileRow[]> {
  return (await db.query<DeliveryFileRow>('SELECT * FROM delivery_files WHERE bid_id = $1 ORDER BY version', [bidId])).rows;
}

export async function getDeliveryFile(db: Queryable, bidId: string, version: number): Promise<DeliveryFileRow | null> {
  const { rows } = await db.query<DeliveryFileRow>('SELECT * FROM delivery_files WHERE bid_id = $1 AND version = $2', [bidId, version]);
  return rows[0] ?? null;
}

export interface DeliveryEventRow {
  id: number;
  bid_id: string;
  actor: 'creator' | 'brand' | 'system';
  kind: DeliveryEventKind;
  note: string | null;
  version: number | null;
  created_at: Date;
}

export async function listDeliveryEvents(db: Queryable, bidId: string): Promise<DeliveryEventRow[]> {
  return (await db.query<DeliveryEventRow>('SELECT * FROM delivery_events WHERE bid_id = $1 ORDER BY created_at, id', [bidId])).rows;
}

/** Stores a new version and puts the delivery in review. */
export async function insertDeliveryVersion(
  client: Client,
  bidId: string,
  version: number,
  file: { storedName: string; originalName: string; contentType: string; sizeBytes: number },
): Promise<void> {
  await client.query(
    `INSERT INTO delivery_files (bid_id, version, stored_name, original_name, content_type, size_bytes)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [bidId, version, file.storedName, file.originalName, file.contentType, file.sizeBytes],
  );
  await client.query(
    `UPDATE bids SET delivery_stage = 'in_review', delivery_version = $2, last_upload_at = now(), delivery_updated_at = now()
      WHERE id = $1`,
    [bidId, version],
  );
}

export async function markRevisionRequested(client: Client, bidId: string): Promise<void> {
  await client.query(
    `UPDATE bids SET delivery_stage = 'revision_requested', revision_used = true, delivery_updated_at = now() WHERE id = $1`,
    [bidId],
  );
}

/** True when the brand's download of this version was already logged within the last hour. */
export async function downloadLoggedRecently(db: Queryable, bidId: string, version: number): Promise<boolean> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM delivery_events
      WHERE bid_id = $1 AND kind = 'downloaded' AND version = $2 AND created_at > now() - interval '1 hour' LIMIT 1`,
    [bidId, version],
  );
  return (rowCount ?? 0) > 0;
}
