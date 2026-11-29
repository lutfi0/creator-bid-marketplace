import multipart from '@fastify/multipart';
import {
  allowedDeliveryActions,
  deliveryStage,
  deliveryWaitsFor,
  NOTE_MAX_LENGTH,
  refuseDeliveryAction,
  REVISION_NOTE_MIN_LENGTH,
  type DeliveryAction,
  type DeliveryRefusal,
  type DeliverySide,
} from '@bidbrief/domain';
import {
  approveDelivery,
  autoApproveSeconds,
  completeDelivery,
  publish,
  recordDeliveryEvent,
  withTransaction,
  type Client,
} from '@bidbrief/infra';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app';
import { conflict, invalid, notFound } from '../errors';
import * as deliveryStore from '../store/delivery';
import type { DeliveryBid } from '../store/delivery';
import { formatBytes, openUpload, parseRange, removeUpload, storeUpload, uploadSettings, type UploadSettings } from '../services/uploads';
import { isGuestRequest } from '../guest';

/**
 * The delivery of an accepted offer, for both sides.
 *
 * A creator reaches it through their own offers, a brand through its own campaigns. Both see the
 * same thing: the versions, the stage and one log. Who may do what is decided by the rules in
 * `@bidbrief/domain` (`refuseDeliveryAction`); this file checks whose delivery it is and writes.
 */

/** Days an accepted creator has, counted from the close, to finish the delivery. */
const DELIVERY_DAYS = 7;

const creatorParams = z.object({ id: z.uuid(), campaignId: z.uuid() });
const brandParams = z.object({ id: z.uuid(), campaignId: z.uuid(), bidId: z.uuid() });
const versionParam = z.object({ version: z.coerce.number().int().min(1).max(2) });
const note = z.string().trim().min(1).max(NOTE_MAX_LENGTH);
const noteInput = z.object({ note });
const optionalNoteInput = z.object({ note: note.optional() });
const revisionInput = z.object({
  note: z
    .string()
    .trim()
    .min(REVISION_NOTE_MIN_LENGTH, `Say what should change, in at least ${REVISION_NOTE_MIN_LENGTH} characters.`)
    .max(NOTE_MAX_LENGTH),
});

const REFUSAL: Record<DeliveryRefusal, { code: string; message: string }> = {
  not_your_step: { code: 'not_your_step', message: 'This step belongs to the other side.' },
  nothing_to_review: { code: 'nothing_to_review', message: 'There is no video waiting for a review.' },
  revision_already_used: {
    code: 'revision_already_used',
    message:
      'A revision was already requested for this video. The rate was agreed for one video with one round of changes, so the next step is to approve it.',
  },
  not_approved_yet: { code: 'not_approved_yet', message: 'The video has to be approved before its link can be sent.' },
  already_in_review: { code: 'already_in_review', message: 'This version is with the brand. A new one can be sent if they ask for a revision.' },
  already_approved: { code: 'already_approved', message: 'This video is already approved.' },
  delivery_complete: { code: 'delivery_complete', message: 'This delivery is complete.' },
};

function check(bid: DeliveryBid, side: DeliverySide, action: DeliveryAction): void {
  const refusal = refuseDeliveryAction({ stage: deliveryStage(bid.delivery_stage), revisionUsed: bid.revision_used }, side, action);
  if (refusal) throw conflict(REFUSAL[refusal].code, REFUSAL[refusal].message);
}

/** The delivery as both sides see it. `filesUrl` is where this side fetches the versions from. */
async function deliveryView(db: Client | Deps['pool'], bid: DeliveryBid, side: DeliverySide, filesUrl: string, settings: UploadSettings) {
  const [files, events] = await Promise.all([deliveryStore.listDeliveryFiles(db, bid.id), deliveryStore.listDeliveryEvents(db, bid.id)]);
  const stage = deliveryStage(bid.delivery_stage);
  const reviewSeconds = autoApproveSeconds();
  return {
    bidId: bid.id,
    side,
    campaign: {
      id: bid.campaign_id,
      title: bid.campaign_title,
      platform: bid.campaign_platform,
      currency: bid.campaign_currency,
      advertiserId: bid.advertiser_id,
      advertiserName: bid.advertiser_name,
    },
    creator: { id: bid.creator_id, handle: bid.creator_handle, displayName: bid.creator_name },
    amountMinor: bid.amount_minor,
    stage,
    version: bid.delivery_version,
    revisionUsed: bid.revision_used,
    /** Whose move it is, and what this side may do now. */
    waitingFor: deliveryWaitsFor(stage),
    actions: allowedDeliveryActions({ stage, revisionUsed: bid.revision_used }, side),
    deliverBy: bid.campaign_closed_at ? new Date(bid.campaign_closed_at.getTime() + DELIVERY_DAYS * 86_400_000) : null,
    /** When a video in review is approved without the brand, if the brand does nothing. */
    autoApproveAt: stage === 'in_review' && bid.last_upload_at ? new Date(bid.last_upload_at.getTime() + reviewSeconds * 1000) : null,
    autoApproveDays: Math.round((reviewSeconds / 86_400) * 10) / 10,
    maxUploadBytes: settings.maxBytes,
    files: files.map((file) => ({
      version: file.version,
      originalName: file.original_name,
      contentType: file.content_type,
      sizeBytes: file.size_bytes,
      uploadedAt: file.created_at,
      url: `${filesUrl}/${file.version}`,
    })),
    link: bid.delivered_at ? { url: bid.delivery_url, deliveredAt: bid.delivered_at } : null,
    payout: { status: bid.payout_released_at ? ('released' as const) : ('held' as const), releasedAt: bid.payout_released_at },
    events: events.map((event) => ({
      id: event.id,
      actor: event.actor,
      kind: event.kind,
      note: event.note,
      version: event.version,
      at: event.created_at,
    })),
  };
}

const creatorFilesUrl = (creatorId: string, campaignId: string): string => `/api/creators/${creatorId}/bids/${campaignId}/delivery/files`;
const brandFilesUrl = (advertiserId: string, campaignId: string, bidId: string): string =>
  `/api/advertisers/${advertiserId}/campaigns/${campaignId}/deliveries/${bidId}/files`;

/**
 * Completes an approved delivery with the public link. Used by the long-standing
 * `PUT /api/creators/:id/bids/:campaignId/delivery` route, which keeps its address and its answer.
 */
export async function submitDeliveryLink(client: Client, campaignId: string, creatorId: string, url: string): Promise<void> {
  const bid = await deliveryStore.getDeliveryBid(client, { campaignId, creatorId }, true);
  if (!bid) throw conflict('not_accepted', 'Only a creator whose offer was accepted on this campaign can deliver a video.');
  check(bid, 'creator', 'submit_link');
  await completeDelivery(client, bid, bid.campaign_currency, url);
}

export async function registerDeliveryRoutes(fastify: FastifyInstance, deps: Deps): Promise<void> {
  const settings: UploadSettings = { ...uploadSettings(), ...(deps.uploads ?? {}) };

  // One file per request, and nothing else large. The parser stops reading at the size limit.
  await fastify.register(multipart, {
    limits: { files: 1, fileSize: settings.maxBytes, fields: 4, fieldSize: 4 * 1024 },
    // A file over the limit is cut off and marked, so the answer can say what the limit is.
    throwFileSizeLimit: false,
  });

  const forCreator = async (db: Client | Deps['pool'], params: unknown, lock = false): Promise<DeliveryBid> => {
    const { id, campaignId } = creatorParams.parse(params);
    const bid = await deliveryStore.getDeliveryBid(db, { campaignId, creatorId: id }, lock);
    if (!bid) throw notFound('Delivery');
    return bid;
  };
  /** A brand only reaches deliveries on its own campaigns. Anything else is "not found". */
  const forBrand = async (db: Client | Deps['pool'], params: unknown, lock = false): Promise<DeliveryBid> => {
    const { id, campaignId, bidId } = brandParams.parse(params);
    const bid = await deliveryStore.getDeliveryBid(db, { campaignId, bidId }, lock);
    if (!bid || bid.advertiser_id !== id) throw notFound('Delivery');
    return bid;
  };
  const viewForCreator = (db: Client | Deps['pool'], bid: DeliveryBid) =>
    deliveryView(db, bid, 'creator', creatorFilesUrl(bid.creator_id, bid.campaign_id), settings);
  const viewForBrand = (db: Client | Deps['pool'], bid: DeliveryBid) =>
    deliveryView(db, bid, 'brand', brandFilesUrl(bid.advertiser_id, bid.campaign_id, bid.id), settings);

  /* ---------- The creator's side ---------- */

  fastify.get('/api/creators/:id/bids/:campaignId/delivery', async (request) => viewForCreator(deps.pool, await forCreator(deps.pool, request.params)));

  /**
   * Uploads the raw cut: version 1, or version 2 after a request for a revision.
   * Multipart, with the optional `note` field before the `file` part.
   */
  fastify.post('/api/creators/:id/bids/:campaignId/delivery/upload', async (request) => {
    if (!request.isMultipart()) throw invalid('not_multipart', 'Send the video as a multipart form with a "file" part.');
    // Refuse before reading a byte when it is not the creator's turn.
    check(await forCreator(deps.pool, request.params), 'creator', 'upload');

    const part = await request.file();
    if (!part) throw invalid('file_missing', 'Choose a video file to upload.');
    const noteField = part.fields['note'];
    const noteText = noteField && 'value' in noteField ? String(noteField.value).trim().slice(0, NOTE_MAX_LENGTH) : '';

    const stored = await storeUpload(settings, part.file, part.mimetype);
    try {
      return await withTransaction(deps.pool, async (client) => {
        const bid = await forCreator(client, request.params, true);
        check(bid, 'creator', 'upload');
        const version = bid.delivery_version + 1;
        await deliveryStore.insertDeliveryVersion(client, bid.id, version, {
          storedName: stored.storedName,
          originalName: cleanFileName(part.filename),
          contentType: stored.contentType,
          sizeBytes: stored.sizeBytes,
        });
        await recordDeliveryEvent(client, bid.id, 'creator', version === 1 ? 'uploaded' : 'revised', { note: noteText, version });
        await publish(client, { type: 'delivery.changed', campaignId: bid.campaign_id });
        return viewForCreator(client, await forCreator(client, request.params));
      });
    } catch (error) {
      // The file is only worth keeping if the database knows about it.
      await removeUpload(settings, stored.storedName);
      throw error;
    }
  });

  fastify.post('/api/creators/:id/bids/:campaignId/delivery/notes', async (request) => {
    const body = noteInput.parse(request.body);
    return withTransaction(deps.pool, async (client) => {
      const bid = await forCreator(client, request.params, true);
      check(bid, 'creator', 'note');
      await recordDeliveryEvent(client, bid.id, 'creator', 'note', { note: body.note });
      await publish(client, { type: 'delivery.changed', campaignId: bid.campaign_id });
      return viewForCreator(client, bid);
    });
  });

  fastify.get('/api/creators/:id/bids/:campaignId/delivery/files/:version', async (request, reply) => {
    const bid = await forCreator(deps.pool, request.params);
    return sendFile(deps.pool, request, reply, bid, settings);
  });

  /* ---------- The brand's side ---------- */

  fastify.get('/api/advertisers/:id/campaigns/:campaignId/deliveries/:bidId', async (request) =>
    viewForBrand(deps.pool, await forBrand(deps.pool, request.params)),
  );

  fastify.post('/api/advertisers/:id/campaigns/:campaignId/deliveries/:bidId/approve', async (request) => {
    const body = optionalNoteInput.parse(request.body ?? {});
    return withTransaction(deps.pool, async (client) => {
      const bid = await forBrand(client, request.params, true);
      check(bid, 'brand', 'approve');
      await approveDelivery(client, bid.id, 'brand', { note: body.note });
      await publish(client, { type: 'delivery.changed', campaignId: bid.campaign_id });
      return viewForBrand(client, await forBrand(client, request.params));
    });
  });

  /** Asks for changes. Possible once per delivery, and it has to say what should change. */
  fastify.post('/api/advertisers/:id/campaigns/:campaignId/deliveries/:bidId/revision', async (request) => {
    const body = revisionInput.parse(request.body);
    return withTransaction(deps.pool, async (client) => {
      const bid = await forBrand(client, request.params, true);
      check(bid, 'brand', 'request_revision');
      await deliveryStore.markRevisionRequested(client, bid.id);
      await recordDeliveryEvent(client, bid.id, 'brand', 'revision_requested', { note: body.note, version: bid.delivery_version });
      await publish(client, { type: 'delivery.changed', campaignId: bid.campaign_id });
      return viewForBrand(client, await forBrand(client, request.params));
    });
  });

  fastify.post('/api/advertisers/:id/campaigns/:campaignId/deliveries/:bidId/notes', async (request) => {
    const body = noteInput.parse(request.body);
    return withTransaction(deps.pool, async (client) => {
      const bid = await forBrand(client, request.params, true);
      check(bid, 'brand', 'note');
      await recordDeliveryEvent(client, bid.id, 'brand', 'note', { note: body.note });
      await publish(client, { type: 'delivery.changed', campaignId: bid.campaign_id });
      return viewForBrand(client, bid);
    });
  });

  /**
   * The video itself. Without `download=1` it is played in the page. With it, the browser saves
   * it, and the download is written to the log (once an hour per version, so a retry is not noise).
   */
  fastify.get('/api/advertisers/:id/campaigns/:campaignId/deliveries/:bidId/files/:version', async (request, reply) => {
    const bid = await forBrand(deps.pool, request.params);
    const download = (request.query as { download?: string }).download === '1';
    if (download && !isGuestRequest(request) && deliveryStage(bid.delivery_stage) !== 'completed') {
      const { version } = versionParam.parse(request.params);
      await withTransaction(deps.pool, async (client) => {
        if (await deliveryStore.downloadLoggedRecently(client, bid.id, version)) return;
        await recordDeliveryEvent(client, bid.id, 'brand', 'downloaded', { version });
        await publish(client, { type: 'delivery.changed', campaignId: bid.campaign_id });
      });
    }
    return sendFile(deps.pool, request, reply, bid, settings, download);
  });

  fastify.log.info(
    { uploadDir: settings.dir, maxUpload: formatBytes(settings.maxBytes), autoApproveDays: autoApproveSeconds() / 86_400 },
    'DELIVERY REVIEW: uploaded videos are stored as files on local disk (UPLOAD_DIR). They are not scanned for viruses and not ' +
      'transcoded; a file is accepted on its type and first bytes. A video the brand does not review in time is approved ' +
      'automatically by the worker (REVIEW_AUTO_APPROVE_DAYS). Production would use object storage, a scanner and a transcoder.',
  );
}

/** Streams one version, whole or the byte range the player asked for. */
async function sendFile(
  db: Deps['pool'],
  request: FastifyRequest,
  reply: FastifyReply,
  bid: DeliveryBid,
  settings: UploadSettings,
  download = false,
): Promise<FastifyReply> {
  const { version } = versionParam.parse(request.params);
  const row = await deliveryStore.getDeliveryFile(db, bid.id, version);
  const file = row ? await openUpload(settings, row.stored_name) : null;
  if (!row || !file) throw notFound('Video');

  const fallback = `video-v${row.version}.${row.stored_name.split('.').pop()}`;
  void reply
    .header('Content-Type', row.content_type)
    .header('Accept-Ranges', 'bytes')
    // Only the two accounts on this delivery may see it, so no shared cache may keep it.
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .header(
      'Content-Disposition',
      `${download ? 'attachment' : 'inline'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(row.original_name)}`,
    );

  const header = request.headers.range;
  if (header) {
    const range = parseRange(header, file.size);
    if (!range) return reply.status(416).header('Content-Range', `bytes */${file.size}`).send();
    return reply
      .status(206)
      .header('Content-Range', `bytes ${range.start}-${range.end}/${file.size}`)
      .header('Content-Length', range.end - range.start + 1)
      .send(file.read(range));
  }
  return reply.header('Content-Length', file.size).send(file.read());
}

/** Keeps a file name readable and harmless: it is only ever shown and offered as a download name. */
function cleanFileName(name: string | undefined): string {
  const base = (name ?? '').split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/[^\p{L}\p{N} ._()-]/gu, '_').trim().slice(0, 120);
  return cleaned || 'video';
}
