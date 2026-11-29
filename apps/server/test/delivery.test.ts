import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { allowedDeliveryActions, refuseDeliveryAction, sniffVideoType, type DeliveryStage } from '@bidbrief/domain';
import { dispatchOutbox, type Pool } from '@bidbrief/infra';
import { createTestPool, FakeLedger, insertTestAdvertiser, insertTestBid, insertTestCampaign, insertTestCreator, resetData } from '@bidbrief/infra/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';
import { demoVideo } from '../src/services/delivery-sample';
import { parseRange } from '../src/services/uploads';

let pool: Pool;
let app: App;
let ledger: FakeLedger;
let uploadDir: string;
let advertiserId: string;
let otherAdvertiserId: string;
let creatorId: string;
let otherCreatorId: string;
let campaignId: string;
let bidId: string;

const MP4 = demoVideo();
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 1)]);
const LINK = 'https://www.tiktok.com/@creator/video/7301234567890123456';

beforeAll(async () => {
  pool = await createTestPool();
  uploadDir = await mkdtemp(path.join(tmpdir(), 'bidbrief-uploads-'));
});
afterAll(async () => {
  await pool.end();
  await rm(uploadDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await resetData(pool);
  ledger = new FakeLedger();
  app = await buildApp({ pool, ledger, feeBps: 1500, uploads: { dir: uploadDir, maxBytes: 64 * 1024 } });
  advertiserId = await insertTestAdvertiser(pool, 'Luma Beauty');
  otherAdvertiserId = await insertTestAdvertiser(pool, 'Other Brand');
  creatorId = await insertTestCreator(pool);
  otherCreatorId = await insertTestCreator(pool);
  campaignId = await insertTestCampaign(pool, advertiserId, { closesIn: 3600, budgetMinor: 1_000_000 });
  // The campaign as the worker leaves it: closed, with this creator's offer accepted.
  bidId = await insertTestBid(pool, campaignId, creatorId, 30_000);
  await pool.query(`UPDATE bids SET status = 'won', rank = 1, decided_at = now() WHERE id = $1`, [bidId]);
  await pool.query(
    `UPDATE campaigns SET status = 'closed', closed_at = now(), spent_minor = 34500, payout_minor = 30000, fee_minor = 4500,
            refund_minor = budget_minor - 34500, winners = 1 WHERE id = $1`,
    [campaignId],
  );
});

const creatorUrl = (suffix = '', creator = creatorId): string => `/api/creators/${creator}/bids/${campaignId}/delivery${suffix}`;
const brandUrl = (suffix = '', advertiser = advertiserId, bid = bidId): string =>
  `/api/advertisers/${advertiser}/campaigns/${campaignId}/deliveries/${bid}${suffix}`;

async function request(method: 'GET' | 'PUT' | 'POST', url: string, payload?: unknown, headers: Record<string, string> = {}) {
  const response = await app.fastify.inject({ method, url, payload: payload as object | undefined, headers });
  const isJson = String(response.headers['content-type'] ?? '').includes('json');
  return { status: response.statusCode, body: isJson ? response.json() : null, raw: response.rawPayload, headers: response.headers };
}

/** A multipart upload the way a browser sends it: the note first, then the file. */
async function upload(content: Buffer, options: { type?: string; name?: string; note?: string; creator?: string } = {}) {
  const boundary = '----bidbrieftest';
  const parts: Buffer[] = [];
  if (options.note !== undefined) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="note"\r\n\r\n${options.note}\r\n`));
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${options.name ?? 'cut.mp4'}"\r\nContent-Type: ${options.type ?? 'video/mp4'}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  const response = await app.fastify.inject({
    method: 'POST',
    url: creatorUrl('/upload', options.creator ?? creatorId),
    payload: Buffer.concat(parts),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  });
  return { status: response.statusCode, body: response.json() };
}

const kinds = (body: { events: { kind: string }[] }): string[] => body.events.map((event) => event.kind);

describe('the rules of a delivery', () => {
  const stages: DeliveryStage[] = ['awaiting_upload', 'in_review', 'revision_requested', 'approved', 'completed'];

  it('gives each side exactly the actions of its turn', () => {
    const actions = (stage: DeliveryStage, side: 'creator' | 'brand', revisionUsed = false) => allowedDeliveryActions({ stage, revisionUsed }, side);
    expect(actions('awaiting_upload', 'creator')).toEqual(['upload', 'note']);
    expect(actions('awaiting_upload', 'brand')).toEqual(['note']);
    expect(actions('in_review', 'creator')).toEqual(['note']);
    expect(actions('in_review', 'brand')).toEqual(['approve', 'request_revision', 'note']);
    expect(actions('in_review', 'brand', true)).toEqual(['approve', 'note']);
    expect(actions('revision_requested', 'creator', true)).toEqual(['upload', 'note']);
    expect(actions('revision_requested', 'brand', true)).toEqual(['note']);
    expect(actions('approved', 'creator')).toEqual(['submit_link', 'note']);
    expect(actions('approved', 'brand')).toEqual(['note']);
    for (const side of ['creator', 'brand'] as const) expect(actions('completed', side, true)).toEqual([]);
  });

  it('never lets a side take the other side’s step, at any stage', () => {
    for (const stage of stages) {
      for (const revisionUsed of [false, true]) {
        const state = { stage, revisionUsed };
        expect(refuseDeliveryAction(state, 'brand', 'upload')).not.toBeNull();
        expect(refuseDeliveryAction(state, 'brand', 'submit_link')).not.toBeNull();
        expect(refuseDeliveryAction(state, 'creator', 'approve')).not.toBeNull();
        expect(refuseDeliveryAction(state, 'creator', 'request_revision')).not.toBeNull();
      }
    }
  });

  it('names the one-revision rule when a second revision is asked for', () => {
    expect(refuseDeliveryAction({ stage: 'in_review', revisionUsed: true }, 'brand', 'request_revision')).toBe('revision_already_used');
    expect(refuseDeliveryAction({ stage: 'approved', revisionUsed: false }, 'creator', 'submit_link')).toBeNull();
    expect(refuseDeliveryAction({ stage: 'in_review', revisionUsed: false }, 'creator', 'submit_link')).toBe('not_approved_yet');
  });

  it('recognises a video by its first bytes', () => {
    expect(sniffVideoType(MP4.subarray(0, 16))).toBe('video/mp4');
    expect(sniffVideoType(WEBM.subarray(0, 16))).toBe('video/webm');
    expect(sniffVideoType(Buffer.from('\0\0\0\x14ftypqt  \0\0\0\0', 'latin1'))).toBe('video/quicktime');
    expect(sniffVideoType(Buffer.from('<html><body>not a video</body></html>'))).toBeNull();
    expect(sniffVideoType(Buffer.from('%PDF-1.7 0000000'))).toBeNull();
    expect(sniffVideoType(Buffer.alloc(3))).toBeNull();
  });

  it('reads byte ranges the way a video player asks for them', () => {
    expect(parseRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=900-', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange('bytes=0-5000', 1000)).toEqual({ start: 0, end: 999 });
    expect(parseRange('bytes=1000-', 1000)).toBeNull();
    expect(parseRange('items=0-1', 1000)).toBeNull();
  });
});

describe('uploading the video', () => {
  it('starts with nothing uploaded and the creator to move', async () => {
    const { status, body } = await request('GET', creatorUrl());
    expect(status).toBe(200);
    expect(body).toMatchObject({ stage: 'awaiting_upload', version: 0, revisionUsed: false, waitingFor: 'creator', side: 'creator' });
    expect(body.actions).toEqual(['upload', 'note']);
    expect(body.payout).toEqual({ status: 'held', releasedAt: null });
    expect(body.files).toEqual([]);
    expect(body.maxUploadBytes).toBe(64 * 1024);
  });

  it('stores an MP4 under a random name and puts the delivery in review', async () => {
    const { status, body } = await upload(MP4, { name: '../../my cut (final).mp4', note: 'First cut.' });
    expect(status).toBe(200);
    expect(body).toMatchObject({ stage: 'in_review', version: 1, waitingFor: 'brand' });
    expect(body.autoApproveAt).not.toBeNull();
    expect(body.files).toHaveLength(1);
    // The name is kept for people to read, with everything that could be a path taken out.
    expect(body.files[0]).toMatchObject({ version: 1, originalName: 'my cut (final).mp4', contentType: 'video/mp4', sizeBytes: MP4.length });
    expect(body.events).toMatchObject([{ actor: 'creator', kind: 'uploaded', note: 'First cut.', version: 1 }]);

    const stored = await pool.query<{ stored_name: string }>('SELECT stored_name FROM delivery_files WHERE bid_id = $1', [bidId]);
    expect(stored.rows[0]?.stored_name).toMatch(/^[0-9a-f]{32}\.mp4$/);
    expect(await readdir(uploadDir)).toContain(stored.rows[0]?.stored_name);
  });

  it('accepts WebM and takes the type from the bytes', async () => {
    const { status, body } = await upload(WEBM, { type: 'video/webm', name: 'cut.webm' });
    expect(status).toBe(200);
    expect(body.files[0].contentType).toBe('video/webm');
  });

  it.each([
    ['a text file called .mp4', Buffer.from('this is not a video at all, only words'), 'video/mp4', 'not_a_video'],
    ['a video with another type on the label', MP4, 'image/png', 'not_a_video'],
    ['WebM bytes labelled MP4', WEBM, 'video/mp4', 'not_a_video'],
    ['an empty file', Buffer.alloc(0), 'video/mp4', 'file_empty'],
    ['a file over the limit', Buffer.concat([MP4, Buffer.alloc(70 * 1024, 7)]), 'video/mp4', 'file_too_large'],
  ])('refuses %s and keeps nothing', async (_what, content, type, code) => {
    const before = await readdir(uploadDir);
    const { status, body } = await upload(content, { type });
    expect(status).toBe(422);
    expect(body.error.code).toBe(code);
    expect(await readdir(uploadDir)).toEqual(before);
    expect((await request('GET', creatorUrl())).body.stage).toBe('awaiting_upload');
  });

  it('refuses a request that is not a multipart upload', async () => {
    const { status, body } = await request('POST', creatorUrl('/upload'), { file: 'x' });
    expect(status).toBe(422);
    expect(body.error.code).toBe('not_multipart');
  });

  it('refuses a second upload while the first is in review', async () => {
    await upload(MP4);
    const second = await upload(MP4);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('already_in_review');
    expect((await pool.query('SELECT 1 FROM delivery_files WHERE bid_id = $1', [bidId])).rowCount).toBe(1);
  });

  it('is only there for an accepted offer, and only for its own creator', async () => {
    expect((await request('GET', creatorUrl('', otherCreatorId))).status).toBe(404);
    expect((await upload(MP4, { creator: otherCreatorId })).status).toBe(404);

    await pool.query(`UPDATE bids SET status = 'lost', loss_reason = 'exceeds_remaining_budget' WHERE id = $1`, [bidId]);
    expect((await request('GET', creatorUrl())).status).toBe(404);
    expect((await upload(MP4)).status).toBe(404);
  });
});

describe('reviewing the video', () => {
  beforeEach(async () => {
    await upload(MP4, { note: 'First cut.' });
  });

  it('shows the brand the same delivery, with its own actions', async () => {
    const { status, body } = await request('GET', brandUrl());
    expect(status).toBe(200);
    expect(body).toMatchObject({ side: 'brand', stage: 'in_review', version: 1 });
    expect(body.actions).toEqual(['approve', 'request_revision', 'note']);
    expect(body.files[0].url).toBe(brandUrl('/files/1'));
    expect(JSON.stringify(body)).not.toMatch(/stored_name|storedName/);
  });

  it('hides it from another brand and from a made-up offer id', async () => {
    expect((await request('GET', brandUrl('', otherAdvertiserId))).status).toBe(404);
    expect((await request('POST', brandUrl('/approve', otherAdvertiserId), {})).status).toBe(404);
    expect((await request('GET', brandUrl('/files/1', otherAdvertiserId))).status).toBe(404);
    expect((await request('GET', brandUrl('', advertiserId, '00000000-0000-4000-8000-000000000000'))).status).toBe(404);
    expect((await request('GET', brandUrl())).body.stage).toBe('in_review');
  });

  it('plays the video in ranges and logs a download once', async () => {
    const whole = await request('GET', brandUrl('/files/1'));
    expect(whole.status).toBe(200);
    expect(whole.headers['content-type']).toBe('video/mp4');
    expect(whole.headers['accept-ranges']).toBe('bytes');
    expect(whole.headers['cache-control']).toContain('no-store');
    expect(whole.headers['content-disposition']).toContain('inline');
    expect(whole.raw.equals(MP4)).toBe(true);

    const part = await request('GET', brandUrl('/files/1'), undefined, { range: 'bytes=4-11' });
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 4-11/${MP4.length}`);
    expect(part.raw.toString('latin1')).toBe('ftypisom');
    expect((await request('GET', brandUrl('/files/1'), undefined, { range: 'bytes=999999-' })).status).toBe(416);
    expect((await request('GET', brandUrl('/files/2'))).status).toBe(404);

    // Watching in the page is not a download. Saving the file is, and a retry is not logged twice.
    expect(kinds((await request('GET', brandUrl())).body)).toEqual(['uploaded']);
    const saved = await request('GET', brandUrl('/files/1?download=1'));
    expect(saved.headers['content-disposition']).toContain('attachment');
    await request('GET', brandUrl('/files/1?download=1'));
    const after = (await request('GET', brandUrl())).body;
    expect(kinds(after)).toEqual(['uploaded', 'downloaded']);
    expect(after.events[1]).toMatchObject({ actor: 'brand', version: 1 });

    // The creator can watch their own upload through their own address.
    expect((await request('GET', creatorUrl('/files/1'))).raw.equals(MP4)).toBe(true);
  });

  it('approves, after which the creator can send the link', async () => {
    const approved = await request('POST', brandUrl('/approve'), { note: 'Go ahead and post it.' });
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ stage: 'approved', waitingFor: 'creator', autoApproveAt: null });
    expect(approved.body.actions).toEqual(['note']);
    expect(kinds(approved.body)).toEqual(['uploaded', 'approved']);

    expect((await request('POST', brandUrl('/approve'), {})).body.error.code).toBe('already_approved');
    expect((await request('POST', brandUrl('/revision'), { note: 'Please change the ending.' })).body.error.code).toBe('already_approved');
    expect((await upload(MP4)).body.error.code).toBe('already_approved');
    expect((await request('GET', creatorUrl())).body.actions).toEqual(['submit_link', 'note']);
  });

  it('asks for a revision once, with a note that says what to change', async () => {
    const vague = await request('POST', brandUrl('/revision'), { note: 'redo' });
    expect(vague.status).toBe(400);
    expect((await request('POST', brandUrl('/revision'), {})).status).toBe(400);

    const asked = await request('POST', brandUrl('/revision'), { note: 'Please show the label for a second longer.' });
    expect(asked.status).toBe(200);
    expect(asked.body).toMatchObject({ stage: 'revision_requested', revisionUsed: true, waitingFor: 'creator' });
    expect(asked.body.actions).toEqual(['note']);
    // Nothing to approve until the new version is in.
    expect((await request('POST', brandUrl('/approve'), {})).body.error.code).toBe('nothing_to_review');

    const second = await upload(MP4, { note: 'Label stays for two seconds now.', name: 'cut-v2.mp4' });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ stage: 'in_review', version: 2, revisionUsed: true });
    expect(second.body.files.map((file: { version: number }) => file.version)).toEqual([1, 2]);
    expect(kinds(second.body)).toEqual(['uploaded', 'revision_requested', 'revised']);

    // The second request is refused, and the answer says why.
    const again = await request('POST', brandUrl('/revision'), { note: 'One more change, please, at the end.' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('revision_already_used');
    expect(again.body.error.message).toMatch(/one video/);
    expect((await request('GET', brandUrl())).body.actions).toEqual(['approve', 'note']);

    expect((await request('POST', brandUrl('/approve'), {})).body.stage).toBe('approved');
  });

  it('lets either side leave a note while the delivery is open', async () => {
    expect((await request('POST', brandUrl('/notes'), { note: 'Watching it this afternoon.' })).status).toBe(200);
    const { body } = await request('POST', creatorUrl('/notes'), { note: 'Thanks, no rush.' });
    expect(body.events.slice(1)).toMatchObject([
      { actor: 'brand', kind: 'note', note: 'Watching it this afternoon.' },
      { actor: 'creator', kind: 'note', note: 'Thanks, no rush.' },
    ]);
    expect(body.stage).toBe('in_review');
    expect((await request('POST', creatorUrl('/notes'), { note: '' })).status).toBe(400);
    expect((await request('POST', creatorUrl('/notes'), { note: 'x'.repeat(501) })).status).toBe(400);
  });
});

describe('posting the video and getting paid', () => {
  it('refuses a link before the video is approved', async () => {
    const early = await request('PUT', creatorUrl(), { url: LINK });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('not_approved_yet');

    await upload(MP4);
    expect((await request('PUT', creatorUrl(), { url: LINK })).body.error.code).toBe('not_approved_yet');
    await request('POST', brandUrl('/revision'), { note: 'Please shorten the intro a little.' });
    expect((await request('PUT', creatorUrl(), { url: LINK })).body.error.code).toBe('not_approved_yet');
    expect((await pool.query('SELECT delivered_at FROM bids WHERE id = $1', [bidId])).rows[0].delivered_at).toBeNull();
  });

  it('completes the delivery with the link and releases the payout once', async () => {
    await upload(MP4);
    await request('POST', brandUrl('/approve'), {});

    expect((await request('PUT', creatorUrl(), { url: 'https://www.instagram.com/reel/abc/' })).body.error.code).toBe('wrong_platform_link');
    const done = await request('PUT', creatorUrl(), { url: LINK });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ deliveryStage: 'completed', payout: 'released', delivery: { url: LINK } });

    const view = (await request('GET', brandUrl())).body;
    expect(view).toMatchObject({ stage: 'completed', waitingFor: null, actions: [], link: { url: LINK }, payout: { status: 'released' } });
    expect(kinds(view)).toEqual(['uploaded', 'approved', 'link_submitted', 'payout_released']);

    // Nothing moves any more: no second link, no notes, no uploads.
    expect((await request('PUT', creatorUrl(), { url: LINK })).body.error.code).toBe('delivery_complete');
    expect((await request('POST', creatorUrl('/notes'), { note: 'One more thing.' })).body.error.code).toBe('delivery_complete');
    expect((await upload(MP4)).body.error.code).toBe('delivery_complete');
    expect((await request('POST', brandUrl('/revision'), { note: 'Could you still change it?' })).body.error.code).toBe('delivery_complete');

    const payouts = await pool.query<{ payload: { reference: string; postings: { amount: number; source: string; destination: string }[] } }>(
      `SELECT payload FROM ledger_outbox WHERE kind = 'payout' AND bid_id = $1`,
      [bidId],
    );
    expect(payouts.rows).toHaveLength(1);
    const creator = creatorId.replaceAll('-', '');
    expect(payouts.rows[0]?.payload.postings).toEqual([
      { amount: 30_000, asset: 'EUR/2', source: `creators:${creator}:payable`, destination: `creators:${creator}:paid` },
    ]);
  });

  it('books the payout in the ledger after the settlement, and only once however often it is sent', async () => {
    const creator = creatorId.replaceAll('-', '');
    // What the campaign's creation and its close queued, in that order.
    const posting = (amount: number, source: string, destination: string) => ({ amount, asset: 'EUR/2', source, destination });
    const budget = `campaigns:${campaignId.replaceAll('-', '')}:budget`;
    await pool.query(
      `INSERT INTO ledger_outbox (campaign_id, kind, payload, created_at) VALUES
         ($1, 'reserve', $2, now() - interval '2 hours'), ($1, 'settle', $3, now() - interval '1 hour')`,
      [
        campaignId,
        JSON.stringify({ reference: 'r', metadata: {}, postings: [posting(1_000_000, 'world', budget)] }),
        JSON.stringify({
          reference: 's',
          metadata: {},
          postings: [posting(30_000, budget, `creators:${creator}:payable`), posting(4_500, budget, 'platform:fees'), posting(965_500, budget, 'advertisers:x:refunds')],
        }),
      ],
    );

    await upload(MP4);
    await request('POST', brandUrl('/approve'), {});
    await request('PUT', creatorUrl(), { url: LINK });

    expect((await dispatchOutbox(pool, ledger)).posted).toBe(3);
    expect(ledger.balances.get(`creators:${creator}:payable`)).toBe(0);
    expect(ledger.balances.get(`creators:${creator}:paid`)).toBe(30_000);

    // Sent again, as after a lost answer: the ledger books it once.
    await pool.query(`UPDATE ledger_outbox SET status = 'pending' WHERE kind = 'payout'`);
    expect((await dispatchOutbox(pool, ledger)).posted).toBe(1);
    expect(ledger.balances.get(`creators:${creator}:paid`)).toBe(30_000);
    expect(ledger.transactions).toHaveLength(3);

    // And the database refuses a second payout for the same offer.
    await expect(
      pool.query(`INSERT INTO ledger_outbox (campaign_id, bid_id, kind, payload) VALUES ($1, $2, 'payout', '{}')`, [campaignId, bidId]),
    ).rejects.toThrow(/ledger_outbox_payout_key/);
  });

  it('keeps payouts out of the brand’s money lines and tells both sides where the delivery stands', async () => {
    await upload(MP4);
    const waiting = (await request('GET', `/api/advertisers/${advertiserId}/activity`)).body as { kind: string; bidId: string | null; count: number }[];
    expect(waiting.find((item) => item.kind === 'video_uploaded')).toMatchObject({ bidId, count: 1 });

    const creatorSide = (await request('GET', `/api/creators/${creatorId}/activity`)).body as { kind: string; stage: string }[];
    expect(creatorSide[0]).toMatchObject({ kind: 'won', stage: 'in_review', delivered: false });

    await request('POST', brandUrl('/approve'), {});
    await request('PUT', creatorUrl(), { url: LINK });
    const detail = (await request('GET', `/api/advertisers/${advertiserId}/campaigns/${campaignId}`)).body;
    expect(detail.bids[0]).toMatchObject({ deliveryStage: 'completed', payout: 'released', deliveryVersion: 1 });
    expect(detail.moneyMovements.every((movement: { kind: string }) => movement.kind !== 'payout')).toBe(true);
    const after = (await request('GET', `/api/advertisers/${advertiserId}/activity`)).body as { kind: string }[];
    expect(after.map((item) => item.kind)).toContain('video_delivered');
    expect(after.map((item) => item.kind)).not.toContain('video_uploaded');
  });
});
