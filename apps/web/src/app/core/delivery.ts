import type { Currency, DeliveryAction, DeliveryEventKind, DeliverySide, DeliveryStage, Platform } from '@bidbrief/domain';
import { ApiError } from './api';
import type { IconName } from '../ui/icon';

/** The delivery of an accepted offer, as the server shows it to either side. */
export interface Delivery {
  bidId: string;
  side: DeliverySide;
  campaign: { id: string; title: string; platform: Platform; currency: Currency; advertiserId: string; advertiserName: string };
  creator: { id: string; handle: string; displayName: string };
  amountMinor: number;
  stage: DeliveryStage;
  version: number;
  revisionUsed: boolean;
  waitingFor: DeliverySide | null;
  actions: DeliveryAction[];
  deliverBy: string | null;
  /** When a video in review is approved without the brand, if the brand does nothing. */
  autoApproveAt: string | null;
  autoApproveDays: number;
  maxUploadBytes: number;
  files: DeliveryFile[];
  link: { url: string; deliveredAt: string } | null;
  payout: { status: 'held' | 'released'; releasedAt: string | null };
  events: DeliveryEvent[];
}

export interface DeliveryFile {
  version: number;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  url: string;
}

export interface DeliveryEvent {
  id: number;
  actor: 'creator' | 'brand' | 'system';
  kind: DeliveryEventKind;
  note: string | null;
  version: number | null;
  at: string;
}

/* Words: one place that says how each stage reads to each side. */

interface StageWords {
  /** A few words for a chip or a list. */
  label: string;
  tone: 'info' | 'good' | 'plain';
  /** True when the side reading it has to act. */
  yours: boolean;
}

const CREATOR_STAGE: Record<DeliveryStage, StageWords> = {
  awaiting_upload: { label: 'Upload your video', tone: 'info', yours: true },
  in_review: { label: 'With the brand', tone: 'plain', yours: false },
  revision_requested: { label: 'Revision requested', tone: 'info', yours: true },
  approved: { label: 'Approved: post it', tone: 'info', yours: true },
  completed: { label: 'Done', tone: 'good', yours: false },
};

const BRAND_STAGE: Record<DeliveryStage, StageWords> = {
  awaiting_upload: { label: 'Waiting for the video', tone: 'plain', yours: false },
  in_review: { label: 'Review the video', tone: 'info', yours: true },
  revision_requested: { label: 'Revision on its way', tone: 'plain', yours: false },
  approved: { label: 'Approved, to be posted', tone: 'plain', yours: false },
  completed: { label: 'Posted', tone: 'good', yours: false },
};

export function stageWords(stage: DeliveryStage, side: DeliverySide): StageWords {
  return side === 'creator' ? CREATOR_STAGE[stage] : BRAND_STAGE[stage];
}

/** The four steps shown above a delivery, and which of them a stage is at. */
export const DELIVERY_STEPS = ['Upload', 'Review', 'Post', 'Paid'] as const;

export function stepIndex(stage: DeliveryStage): number {
  switch (stage) {
    case 'awaiting_upload':
      return 0;
    case 'in_review':
    case 'revision_requested':
      return 1;
    case 'approved':
      return 2;
    case 'completed':
      return 4;
  }
}

export const EVENT_ICON: Record<DeliveryEventKind, IconName> = {
  uploaded: 'upload',
  downloaded: 'download',
  revision_requested: 'revise',
  revised: 'upload',
  approved: 'check',
  auto_approved: 'clock',
  link_submitted: 'link',
  payout_released: 'coins',
  note: 'note',
};

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${Math.round((bytes / (1024 * 1024 * 1024)) * 10) / 10} GB`;
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Uploads a video as a multipart form and reports progress from 0 to 1.
 * The note goes first, so the server has it by the time the file starts.
 */
export function uploadDeliveryVideo(
  creatorId: string,
  campaignId: string,
  file: File,
  note: string,
  onProgress: (fraction: number) => void,
): { done: Promise<Delivery>; cancel: () => void } {
  const request = new XMLHttpRequest();
  const done = new Promise<Delivery>((resolve, reject) => {
    const form = new FormData();
    if (note.trim()) form.append('note', note.trim());
    form.append('file', file, file.name);

    request.open('POST', `/api/creators/${creatorId}/bids/${campaignId}/delivery/upload`);
    request.responseType = 'json';
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    });
    request.addEventListener('load', () => {
      const body = request.response as (Delivery & { error?: { code: string; message: string } }) | null;
      if (request.status >= 200 && request.status < 300 && body) return resolve(body);
      reject(
        new ApiError(
          request.status,
          body?.error?.code ?? 'unknown',
          body?.error?.message ?? (request.status === 413 ? 'This file is too large.' : 'The upload did not go through. Please try again.'),
        ),
      );
    });
    request.addEventListener('error', () => reject(new ApiError(0, 'offline', 'The upload was interrupted. Check your connection and try again.')));
    request.addEventListener('abort', () => reject(new ApiError(0, 'cancelled', 'Upload cancelled.')));
    request.send(form);
  });
  return { done, cancel: () => request.abort() };
}
