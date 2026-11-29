/**
 * The delivery of an accepted offer, as rules.
 *
 * The creator uploads the raw cut. The brand approves it or asks once for a revision. Only an
 * approved video is posted in public, and its link completes the delivery and releases the payout.
 *
 * One revision, not more: the rate was agreed for one video. An open number of rounds would let a
 * brand buy more work for the same price, and a creator could never tell what an offer costs them.
 */

export const DELIVERY_STAGES = ['awaiting_upload', 'in_review', 'revision_requested', 'approved', 'completed'] as const;
export type DeliveryStage = (typeof DELIVERY_STAGES)[number];

export type DeliverySide = 'creator' | 'brand';
export type DeliveryAction = 'upload' | 'approve' | 'request_revision' | 'submit_link' | 'note';

export const DELIVERY_EVENT_KINDS = [
  'uploaded',
  'downloaded',
  'revision_requested',
  'revised',
  'approved',
  'auto_approved',
  'link_submitted',
  'payout_released',
  'note',
] as const;
export type DeliveryEventKind = (typeof DELIVERY_EVENT_KINDS)[number];

/** A brand may ask for this many revisions on one delivery. */
export const MAX_REVISIONS = 1;
export const NOTE_MAX_LENGTH = 500;
/** A request for a revision has to say what should change. */
export const REVISION_NOTE_MIN_LENGTH = 10;

export interface DeliveryState {
  stage: DeliveryStage;
  revisionUsed: boolean;
}

export type DeliveryRefusal =
  | 'not_your_step'
  | 'nothing_to_review'
  | 'revision_already_used'
  | 'not_approved_yet'
  | 'already_in_review'
  | 'already_approved'
  | 'delivery_complete';

/** What the stored column means: empty on an accepted offer is "nothing uploaded yet". */
export function deliveryStage(stored: string | null | undefined): DeliveryStage {
  return stored === 'in_review' || stored === 'revision_requested' || stored === 'approved' || stored === 'completed'
    ? stored
    : 'awaiting_upload';
}

/** Null when `side` may do `action` now. Otherwise the reason it is refused. */
export function refuseDeliveryAction(state: DeliveryState, side: DeliverySide, action: DeliveryAction): DeliveryRefusal | null {
  const { stage, revisionUsed } = state;
  if (stage === 'completed') return 'delivery_complete';
  switch (action) {
    case 'note':
      return null;
    case 'upload':
      if (side !== 'creator') return 'not_your_step';
      if (stage === 'in_review') return 'already_in_review';
      if (stage === 'approved') return 'already_approved';
      return null;
    case 'approve':
      if (side !== 'brand') return 'not_your_step';
      if (stage === 'approved') return 'already_approved';
      return stage === 'in_review' ? null : 'nothing_to_review';
    case 'request_revision':
      if (side !== 'brand') return 'not_your_step';
      // Checked before the stage, so a second request always gets the answer that explains the rule.
      if (revisionUsed) return 'revision_already_used';
      if (stage === 'approved') return 'already_approved';
      return stage === 'in_review' ? null : 'nothing_to_review';
    case 'submit_link':
      if (side !== 'creator') return 'not_your_step';
      return stage === 'approved' ? null : 'not_approved_yet';
  }
}

/** Every action `side` may take now, the one that moves the delivery forward first. */
export function allowedDeliveryActions(state: DeliveryState, side: DeliverySide): DeliveryAction[] {
  const order: DeliveryAction[] = ['upload', 'submit_link', 'approve', 'request_revision', 'note'];
  return order.filter((action) => refuseDeliveryAction(state, side, action) === null);
}

/** Whose move it is. Null when the delivery is complete. */
export function deliveryWaitsFor(stage: DeliveryStage): DeliverySide | null {
  if (stage === 'completed') return null;
  return stage === 'in_review' ? 'brand' : 'creator';
}

/**
 * Whether an address points at one video on the platform, and not merely at the platform. It does
 * not check that the video exists or is the approved one; that would need the platform's API.
 */
export function isVideoLink(platform: 'tiktok' | 'instagram', link: string): boolean {
  // Read by hand: this package runs without a browser's or Node's address parser.
  const match = /^https:\/\/([a-z0-9.-]+)(?::443)?(\/[^?#\s]*)?(?:[?#]\S*)?$/i.exec(link.trim());
  if (!match) return false;
  const host = match[1]!.toLowerCase();
  const path = match[2] ?? '/';
  const home = platform === 'tiktok' ? 'tiktok.com' : 'instagram.com';
  if (host !== home && !host.endsWith('.' + home)) return false;
  if (platform === 'instagram') return /^\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/[\w-]+\/?$/.test(path);
  // The share links of the app (vm.tiktok.com/XXXX, tiktok.com/t/XXXX) and the full address.
  if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') return /^\/[\w-]{5,}\/?$/.test(path);
  return /^\/@[\w.-]+\/video\/\d+\/?$/.test(path) || /^\/t\/[\w-]{5,}\/?$/.test(path);
}

/* Uploaded files: recognised by their first bytes, not by what the upload says about itself. */

export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
export type VideoType = (typeof VIDEO_TYPES)[number];

/**
 * The kind of video the first bytes of a file belong to, or null when they are none of the three.
 * MP4 and QuickTime start with a box whose type is at byte 4; WebM starts with the EBML marker.
 */
export function sniffVideoType(head: Uint8Array): VideoType | null {
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'video/webm';
  if (head.length < 12) return null;
  const box = String.fromCharCode(head[4]!, head[5]!, head[6]!, head[7]!);
  if (box === 'ftyp') {
    const brand = String.fromCharCode(head[8]!, head[9]!, head[10]!, head[11]!);
    // The same container carries photos (HEIC, AVIF) and sound (M4A). Only video brands count.
    if (brand.startsWith('qt')) return 'video/quicktime';
    return /^(isom|iso[2-9]|mp4[12]|avc1|M4V |M4VH|M4VP|MSNV|dash|3gp\w|3g2\w|f4v )/.test(brand) ? 'video/mp4' : null;
  }
  // Older QuickTime files have no "ftyp" box and start with one of these. The four bytes before the
  // name are the size of the box, so a first byte that is zero tells them from ordinary text.
  if (head[0] === 0 && (box === 'moov' || box === 'mdat' || box === 'wide' || box === 'free' || box === 'skip')) return 'video/quicktime';
  return null;
}

/** MP4 and QuickTime share a container, so either label is accepted for either. */
export function videoTypeMatches(declared: string, sniffed: VideoType): boolean {
  const isoFamily = (type: string): boolean => type === 'video/mp4' || type === 'video/quicktime';
  return declared === sniffed || (isoFamily(declared) && isoFamily(sniffed));
}
