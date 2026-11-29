import { approveDelivery, payoutTransaction, recordDeliveryEvent, type Client } from '@bidbrief/infra';
import { DEMO_CLIPS, findDemoClip } from '../services/demo-clips';
import { DEMO_VIDEO_BYTES, DEMO_VIDEO_NAME, DEMO_VIDEO_TYPE } from '../services/delivery-sample';

/**
 * Gives every accepted offer of a closed demo campaign a delivery with a history.
 *
 * `seed/index.ts` decides which videos were delivered and when the link came in. This adds what lies
 * between the close and that link: the upload, the brand's download, sometimes a revision round,
 * the approval, and the release of the payout, all dated in the past and in order. Accepted
 * offers that were not delivered yet are left at different stages, so every stage of the process
 * can be seen at first start.
 *
 * A few deliveries show a short generated video of their own (`services/demo-clips.ts`). Every other
 * seeded version points at one small placeholder (`services/delivery-sample.ts`), written to the
 * upload directory the first time it is asked for. These are ordinary rows: a tester can go on from
 * any of them and everything that follows is stored like any other delivery.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Has to match the default review period, so "approved automatically" in the history is believable. */
const REVIEW_DAYS = 5;

export interface DeliverySeedSummary {
  completed: number;
  withRevision: number;
  autoApproved: number;
  open: Record<'awaiting_upload' | 'in_review' | 'revision_requested' | 'approved', number>;
}

interface AcceptedRow {
  id: string;
  campaign_id: string;
  creator_id: string;
  amount_minor: number;
  delivered_at: Date | null;
  delivery_url: string | null;
  closed_at: Date;
  currency: string;
  title: string;
  handle: string;
}

const REVISION_NOTES = [
  'Love the opening. Could you show the product label for a second longer before the cut?',
  'The sound drops under the music in the middle part. Can you bring your voice up a little?',
  'Please leave out the line about the price, it changes next month. Everything else is great.',
  'Could the product be in frame from the start? Right now it only appears after ten seconds.',
  'Nice and natural. One thing: the text overlay covers the logo in the last shot.',
  'Can you swap the last clip for the one where you actually use it? That one sells it.',
];
const REVISED_NOTES = [
  'Done, the label stays in frame for two seconds now.',
  'Voice is up and the music is lower in the middle.',
  'Took the price line out and tightened the ending.',
  'Re-cut so the product is there from the first frame.',
  'Moved the overlay up, the logo is clear now.',
  'Swapped the last clip as asked.',
];
const UPLOAD_NOTES = ['First cut, shot this morning.', 'Here is the cut. Happy to adjust the ending.', 'Kept it to 22 seconds, natural light as in the brief.', null, null, null];
const APPROVAL_NOTES = ['Exactly what we hoped for. Go ahead and post it.', 'Approved, thank you!', 'Looks great, post whenever you like.', null, null, null, null];

export async function seedDeliveryHistory(client: Client, now: number): Promise<DeliverySeedSummary> {
  const summary: DeliverySeedSummary = {
    completed: 0,
    withRevision: 0,
    autoApproved: 0,
    open: { awaiting_upload: 0, in_review: 0, revision_requested: 0, approved: 0 },
  };

  const { rows } = await client.query<AcceptedRow>(
    `SELECT b.id, b.campaign_id, b.creator_id, b.amount_minor, b.delivered_at, b.delivery_url, c.closed_at, c.currency, c.title, cr.handle
       FROM bids b JOIN campaigns c ON c.id = b.campaign_id JOIN creators cr ON cr.id = b.creator_id
      WHERE b.status = 'won' AND c.status = 'closed'
      ORDER BY c.closed_at, b.rank, b.id`,
  );

  // The creator the tour follows gets one delivery waiting for her upload and one where the brand
  // asked for a revision: her two latest, taken back from "delivered".
  const tour = rows.filter((row) => row.handle === 'milabrandt' && row.delivered_at).sort((a, b) => b.closed_at.getTime() - a.closed_at.getTime());
  const forced = new Map<string, 'revision_requested' | 'awaiting_upload'>();
  if (tour[0]) forced.set(tour[0].id, 'revision_requested');
  if (tour[1]) forced.set(tour[1].id, 'awaiting_upload');
  for (const id of forced.keys()) {
    await client.query(
      `UPDATE bids SET delivery_url = NULL, delivered_at = NULL, delivery_stage = NULL, payout_released_at = NULL, delivery_updated_at = NULL
        WHERE id = $1`,
      [id],
    );
  }

  let openIndex = 0;
  for (const row of rows) {
    const random = generator(`${row.title}:${row.handle}`);
    const closed = row.closed_at.getTime();
    const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)] as T;
    const own = DEMO_CLIPS.find((clip) => clip.handle === row.handle && clip.campaignTitle === row.title);
    const found = own ? await findDemoClip(own.file) : null;
    const video = own && found ? { name: own.file, bytes: found.size } : { name: DEMO_VIDEO_NAME, bytes: DEMO_VIDEO_BYTES };
    const file = (version: number, at: Date): Promise<unknown> =>
      client.query(
        `INSERT INTO delivery_files (bid_id, version, stored_name, original_name, content_type, size_bytes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [row.id, version, video.name, `${row.handle.replaceAll('.', '-')}-${slug(row.title)}-v${version}.mp4`, DEMO_VIDEO_TYPE, video.bytes, at],
      );
    const upload = async (version: number, at: Date, note: string | null): Promise<void> => {
      await file(version, at);
      await client.query(
        `UPDATE bids SET delivery_stage = 'in_review', delivery_version = $2, last_upload_at = $3, delivery_updated_at = $3 WHERE id = $1`,
        [row.id, version, at],
      );
      await recordDeliveryEvent(client, row.id, 'creator', version === 1 ? 'uploaded' : 'revised', { note, version, at });
    };
    const requestRevision = async (at: Date, note: string): Promise<void> => {
      await client.query(
        `UPDATE bids SET delivery_stage = 'revision_requested', revision_used = true, delivery_updated_at = $2 WHERE id = $1`,
        [row.id, at],
      );
      await recordDeliveryEvent(client, row.id, 'brand', 'revision_requested', { note, version: 1, at });
    };

    const forcedStage = forced.get(row.id);
    if (row.delivered_at && !forcedStage) {
      /* ---------- A finished delivery: fill in what happened before the link ---------- */
      let linkAt = row.delivered_at.getTime();
      // A delivery with its own video went through in one round: there is only the one cut to show.
      const roll = own ? 1 : random();
      const autoFits = closed + 0.4 * DAY + REVIEW_DAYS * DAY + 12 * HOUR < now;

      // The link was written by seed.ts with the stage already "completed". Step back to the start.
      await client.query(`UPDATE bids SET delivery_stage = NULL, delivery_url = NULL, delivered_at = NULL, payout_released_at = NULL WHERE id = $1`, [row.id]);

      if (roll < 0.22) {
        const span = linkAt - closed;
        const index = Math.floor(random() * REVISION_NOTES.length);
        await upload(1, new Date(closed + span * 0.22), pick(UPLOAD_NOTES));
        await recordDeliveryEvent(client, row.id, 'brand', 'downloaded', { version: 1, at: new Date(closed + span * 0.33) });
        await requestRevision(new Date(closed + span * 0.42), REVISION_NOTES[index] as string);
        await upload(2, new Date(closed + span * 0.68), REVISED_NOTES[index] as string);
        await approveDelivery(client, row.id, 'brand', { note: pick(APPROVAL_NOTES), at: new Date(closed + span * 0.85) });
        summary.withRevision += 1;
      } else if (roll < 0.3 && autoFits) {
        // The brand never reacted: the review period passed and the job approved it.
        const uploadedAt = closed + (0.2 + random() * 0.2) * DAY;
        const approvedAt = uploadedAt + REVIEW_DAYS * DAY + Math.floor(random() * 40) * 1000;
        linkAt = Math.min(now - HOUR, approvedAt + (2 + random() * 9) * HOUR);
        await upload(1, new Date(uploadedAt), pick(UPLOAD_NOTES));
        await approveDelivery(client, row.id, 'system', { at: new Date(approvedAt) });
        summary.autoApproved += 1;
      } else {
        const span = linkAt - closed;
        await upload(1, new Date(closed + span * (0.3 + random() * 0.15)), own?.uploadNote ?? pick(UPLOAD_NOTES));
        if (random() < 0.7) await recordDeliveryEvent(client, row.id, 'brand', 'downloaded', { version: 1, at: new Date(closed + span * 0.55) });
        await approveDelivery(client, row.id, 'brand', { note: pick(APPROVAL_NOTES), at: new Date(closed + span * (0.65 + random() * 0.15)) });
      }

      await complete(client, row, new Date(linkAt));
      summary.completed += 1;
      continue;
    }

    /* ---------- Not delivered yet: left at a stage, so each one can be seen and continued ---------- */
    const sinceClose = now - closed;
    // Recent enough that the job does not approve it on its first run.
    const recently = (hoursAgoMin: number, hoursAgoMax: number): Date =>
      new Date(Math.max(closed + HOUR, now - (hoursAgoMin + random() * (hoursAgoMax - hoursAgoMin)) * HOUR));
    const stage = forcedStage ?? (sinceClose < 4 * HOUR ? 'awaiting_upload' : (OPEN_CYCLE[openIndex++ % OPEN_CYCLE.length] ?? 'awaiting_upload'));

    if (stage === 'in_review' || stage === 'in_review_v2' || stage === 'revision_requested' || stage === 'approved') {
      const index = Math.floor(random() * REVISION_NOTES.length);
      const first = recently(20, 44);
      await upload(1, first, own?.uploadNote ?? pick(UPLOAD_NOTES));
      if (stage === 'in_review') {
        if (random() < 0.5) await recordDeliveryEvent(client, row.id, 'brand', 'downloaded', { version: 1, at: new Date(first.getTime() + 2 * HOUR) });
      } else if (stage === 'approved') {
        await recordDeliveryEvent(client, row.id, 'brand', 'downloaded', { version: 1, at: new Date(first.getTime() + 3 * HOUR) });
        await approveDelivery(client, row.id, 'brand', { note: pick(APPROVAL_NOTES), at: new Date(first.getTime() + 6 * HOUR) });
      } else {
        await recordDeliveryEvent(client, row.id, 'brand', 'downloaded', { version: 1, at: new Date(first.getTime() + 2 * HOUR) });
        await requestRevision(new Date(first.getTime() + 5 * HOUR), own?.revisionNote ?? (REVISION_NOTES[index] as string));
        if (stage === 'in_review_v2') await upload(2, new Date(first.getTime() + 14 * HOUR), REVISED_NOTES[index] as string);
      }
    }
    summary.open[stage === 'in_review_v2' ? 'in_review' : stage] += 1;
  }

  return summary;
}

/** The stages given, in turn, to accepted offers that are not delivered yet. */
const OPEN_CYCLE = ['in_review', 'revision_requested', 'approved', 'awaiting_upload', 'in_review_v2'] as const;

/** The same writes as `completeDelivery` in @bidbrief/infra, with the link seed.ts invented and a date in the past. */
async function complete(client: Client, row: AcceptedRow, at: Date): Promise<void> {
  const url = row.delivery_url;
  await client.query(
    `UPDATE bids SET delivery_url = $2, delivered_at = $3, delivery_stage = 'completed', payout_released_at = $3, delivery_updated_at = $3
      WHERE id = $1`,
    [row.id, url, at],
  );
  await recordDeliveryEvent(client, row.id, 'creator', 'link_submitted', { at });
  await recordDeliveryEvent(client, row.id, 'system', 'payout_released', { at });
  await client.query(`INSERT INTO ledger_outbox (campaign_id, bid_id, kind, payload, created_at) VALUES ($1, $2, 'payout', $3, $4)`, [
    row.campaign_id,
    row.id,
    JSON.stringify(
      payoutTransaction({ bidId: row.id, campaignId: row.campaign_id, creatorId: row.creator_id, currency: row.currency, amountMinor: row.amount_minor }),
    ),
    at,
  ]);
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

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
