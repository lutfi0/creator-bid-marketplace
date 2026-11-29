// Renders every picture and film into the web app's public folder.
//   npm run render                 all of them
//   npm run render -- brio-loop    only those named
// Uses the Chrome on this computer; set CHROME_PATH if it is somewhere unusual.
import { bundle } from '@remotion/bundler';
import { openBrowser, renderFrames, renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', 'apps', 'web', 'public');
const out = (...parts) => join(publicDir, ...parts);
const browserExecutable = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => path && existsSync(path));

const JOBS = {
  'brio-idle': { still: out('img', 'brio', 'brio-idle.png') },
  'brio-thinking': { still: out('img', 'brio', 'brio-thinking.png') },
  'brio-search': { still: out('img', 'brio', 'brio-search.png') },
  'brio-done': { still: out('img', 'brio', 'brio-done.png') },
  'brio-loop': { video: out('video', 'brio-loop.mp4'), poster: out('video', 'brio-loop.jpg'), posterFrame: 12 },
  'how-it-works': { video: out('video', 'how-it-works.mp4'), poster: out('video', 'how-it-works.jpg'), posterFrame: 95 },
  // A moving picture with a see-through background plays in every browser as WebP. Needs ffmpeg.
  'brio-hello': { webp: out('img', 'brio', 'brio-hello.webp'), poster: out('img', 'brio', 'brio-hello.png') },
};

const wanted = process.argv.slice(2);
mkdirSync(out('img', 'brio'), { recursive: true });
mkdirSync(out('video'), { recursive: true });
const serveUrl = await bundle({ entryPoint: join(here, 'src', 'index.ts'), publicDir });
const chromiumOptions = { gl: 'angle' };
const browser = await openBrowser('chrome', { browserExecutable, chromiumOptions });
const common = { serveUrl, browserExecutable, chromiumOptions, puppeteerInstance: browser };
for (const [id, job] of Object.entries(JOBS)) {
  if (wanted.length && !wanted.includes(id)) continue;
  const composition = await selectComposition({ ...common, id });
  if (job.still) {
    await renderStill({ ...common, composition, output: job.still, imageFormat: 'png' });
  } else if (job.webp) {
    const frames = mkdtempSync(join(tmpdir(), 'brio-'));
    await renderFrames({ ...common, composition, outputDir: frames, imageFormat: 'png', inputProps: {}, onStart: () => undefined, onFrameUpdate: () => undefined });
    const names = readdirSync(frames).sort();
    const [, prefix, digits] = names[0].match(/^(.*?)(\d+)\.png$/);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(composition.fps), '-start_number', '0', '-i', join(frames, `${prefix}%0${digits.length}d.png`),
      '-c:v', 'libwebp_anim', '-quality', '82', '-compression_level', '6', '-loop', '0', job.webp]);
    await renderStill({ ...common, composition, frame: 0, output: job.poster, imageFormat: 'png' });
    rmSync(frames, { recursive: true, force: true });
  } else {
    await renderMedia({ ...common, composition, codec: 'h264', crf: 27, outputLocation: job.video, muted: true, pixelFormat: 'yuv420p', colorSpace: 'bt709', imageFormat: 'png' });
    await renderStill({ ...common, composition, frame: job.posterFrame, output: job.poster, imageFormat: 'jpeg', jpegQuality: 86 });
  }
  console.log('rendered', id);
}
await browser.close({ silent: true });
