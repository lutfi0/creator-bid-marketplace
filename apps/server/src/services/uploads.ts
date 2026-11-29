import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { sniffVideoType, videoTypeMatches, type VideoType } from '@bidbrief/domain';
import { findDemoClip, isDemoClip } from './demo-clips';
import { DEMO_VIDEO_NAME, demoVideo } from './delivery-sample';
import { invalid } from '../errors';

/**
 * Where uploaded videos live: plain files in one directory on local disk.
 *
 * SIMULATED OR NOT BUILT, on purpose, and said where a user meets it:
 * - No object storage. One directory works for one server, or for several that mount the same
 *   volume. Production would write to object storage and hand out signed links.
 * - No virus scan and no transcoding. A file is accepted on its type and its first bytes, stored
 *   as it came and played back by the browser as it is.
 */

export interface UploadSettings {
  dir: string;
  maxBytes: number;
}

export const DEFAULT_MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export function uploadSettings(env: NodeJS.ProcessEnv = process.env): UploadSettings {
  const megabytes = Number(env.UPLOAD_MAX_MB);
  return {
    dir: path.resolve(env.UPLOAD_DIR ?? 'uploads'),
    maxBytes: Number.isFinite(megabytes) && megabytes > 0 ? Math.round(megabytes * 1024 * 1024) : DEFAULT_MAX_UPLOAD_BYTES,
  };
}

const EXTENSION: Record<VideoType, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };

export interface StoredUpload {
  storedName: string;
  contentType: VideoType;
  sizeBytes: number;
}

/**
 * Streams an upload to disk and keeps it only if it is a video.
 *
 * The name on disk is random, so nothing the client sends decides a path. The type is taken from
 * the first bytes of the file, and has to agree with what the upload claimed to be. A file that is
 * too large is cut off by the multipart parser, which sets `truncated`: it is deleted and refused.
 */
export async function storeUpload(
  settings: UploadSettings,
  file: Readable & { truncated?: boolean },
  declaredType: string,
): Promise<StoredUpload> {
  await mkdir(settings.dir, { recursive: true });
  const token = randomBytes(16).toString('hex');
  const temporary = path.join(settings.dir, `${token}.part`);

  try {
    await pipeline(file, createWriteStream(temporary, { flags: 'wx' }));
    if (file.truncated) {
      throw invalid('file_too_large', `This file is larger than ${formatBytes(settings.maxBytes)}. Export a smaller version and try again.`);
    }

    const { size } = await stat(temporary);
    if (size === 0) throw invalid('file_empty', 'This file is empty.');

    const handle = await open(temporary, 'r');
    const head = Buffer.alloc(16);
    try {
      await handle.read(head, 0, 16, 0);
    } finally {
      await handle.close();
    }
    const sniffed = sniffVideoType(head);
    if (!sniffed || !videoTypeMatches(declaredType, sniffed)) {
      throw invalid('not_a_video', 'This file is not an MP4, MOV or WebM video.');
    }

    const storedName = `${token}.${EXTENSION[sniffed]}`;
    await rename(temporary, path.join(settings.dir, storedName));
    return { storedName, contentType: sniffed, sizeBytes: size };
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

export async function removeUpload(settings: UploadSettings, storedName: string): Promise<void> {
  if (storedName === DEMO_VIDEO_NAME || isDemoClip(storedName)) return;
  await unlink(resolveUpload(settings, storedName)).catch(() => undefined);
}

function resolveUpload(settings: UploadSettings, storedName: string): string {
  // Stored names are generated here and checked by the database. This is the last line of defence.
  if (!/^[A-Za-z0-9._-]+$/.test(storedName) || storedName.includes('..')) throw new Error('bad stored name');
  return path.join(settings.dir, storedName);
}

/** Puts the demo clip in the upload directory. Safe to call again. */
export async function ensureDemoVideo(settings: UploadSettings): Promise<void> {
  await mkdir(settings.dir, { recursive: true });
  const target = path.join(settings.dir, DEMO_VIDEO_NAME);
  if (await stat(target).then(() => true, () => false)) return;
  const temporary = `${target}.${randomBytes(4).toString('hex')}.part`;
  await writeFile(temporary, demoVideo());
  await rename(temporary, target);
}

export interface OpenedUpload {
  size: number;
  /** A stream of the whole file, or of the bytes from `start` to `end`, both included. */
  read: (range?: { start: number; end: number }) => Readable;
}

/** Opens a stored file for reading. Null when it is not on disk. */
export async function openUpload(settings: UploadSettings, storedName: string): Promise<OpenedUpload | null> {
  // The demo clip is written on first use, so seeded deliveries play on a fresh volume too.
  if (storedName === DEMO_VIDEO_NAME) await ensureDemoVideo(settings).catch(() => undefined);
  // The demo's own videos ship with the server and are not in the upload directory.
  const file = isDemoClip(storedName) ? (await findDemoClip(storedName))?.path : resolveUpload(settings, storedName);
  if (!file) return null;
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return null;
  return { size: info.size, read: (range) => createReadStream(file, range) };
}

/** "bytes=0-99", "bytes=100-" or "bytes=-500" as a first and last byte. Null when it cannot be served. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!match || (match[1] === '' && match[2] === '')) return null;
  let start: number;
  let end: number;
  if (match[1] === '') {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  return start <= end && start < size ? { start, end } : null;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${Math.round((bytes / (1024 * 1024 * 1024)) * 10) / 10} GB`;
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
