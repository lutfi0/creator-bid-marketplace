import { stat } from 'node:fs/promises';
import path from 'node:path';

/**
 * Short vertical videos for a few seeded deliveries, so the review pages show something worth
 * reviewing. They are generated footage of people who do not exist, like the profile photos. Every
 * other seeded delivery uses the placeholder in `delivery-sample.ts`.
 *
 * The files ship with the server, in `demo-media/`, and are read from there. Nothing copies or
 * deletes them.
 */

export interface DemoClip {
  /** The name stored on the delivery, and the name of the file in `demo-media/`. */
  file: string;
  /** The seeded delivery that shows it. */
  handle: string;
  campaignTitle: string;
  /** Notes in the delivery's history, written to fit what the video shows. */
  uploadNote: string;
  revisionNote?: string;
}

export const DEMO_CLIPS: readonly DemoClip[] = [
  {
    file: 'demo-winter-roast.mp4',
    handle: 'milabrandt',
    campaignTitle: 'Winterröstung',
    uploadNote: 'Filmed at four, just as it got dark.',
    revisionNote: 'Lovely light. Could the bag stand clear of your arm while you pour, so we see all of it?',
  },
  {
    file: 'demo-glow-renew.mp4',
    handle: 'zoe.petrakis',
    campaignTitle: 'Glow Renew: sneak peek',
    uploadNote: 'Unboxing and first application, filmed by the window.',
  },
];

export const isDemoClip = (storedName: string): boolean => DEMO_CLIPS.some((clip) => clip.file === storedName);

/**
 * Where the file of a clip is, with its size, or null when it is not there. DEMO_MEDIA_DIR names the
 * folder; without it, it is looked for from the server's own folder and from the repository's.
 */
export async function findDemoClip(file: string): Promise<{ path: string; size: number } | null> {
  const folders = process.env.DEMO_MEDIA_DIR ? [process.env.DEMO_MEDIA_DIR] : ['demo-media', 'apps/server/demo-media'];
  for (const folder of folders) {
    const candidate = path.resolve(folder, file);
    const info = await stat(candidate).catch(() => null);
    if (info?.isFile()) return { path: candidate, size: info.size };
  }
  return null;
}
