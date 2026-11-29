// Helpers for driving a running stack in a headless browser. BASE says where it is; without it, the
// app on WEB_PORT (from the environment or the repository's .env), or port 8080.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

function webPort() {
  if (process.env.WEB_PORT) return process.env.WEB_PORT;
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');
  const line = existsSync(file) ? readFileSync(file, 'utf8').match(/^\s*WEB_PORT\s*=\s*["']?(\d+)/m) : null;
  return line?.[1] ?? '8080';
}

export const BASE = process.env.BASE ?? `http://localhost:${webPort()}`;
export const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(OUT, { recursive: true });

const CHROMES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Opens a browser with an empty profile. `errors` collects page errors, console errors and 5xx answers. */
export async function open({ width = 1440, height = 900, dark = false, mobile = false, scale = 1 } = {}) {
  const executablePath = CHROMES.find((path) => path && existsSync(path));
  if (!executablePath) throw new Error('No Chrome found. Set CHROME_PATH.');
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-first-run', '--disable-gpu', ...(process.env.CI ? ['--no-sandbox'] : [])] });
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: scale, isMobile: mobile, hasTouch: mobile });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
  const errors = [];
  watch(page, errors);
  return { browser, page, errors };
}

export function watch(page, errors) {
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && errors.push(`console: ${message.text().slice(0, 300)}`));
  page.on('response', (response) => response.status() >= 500 && errors.push(`HTTP ${response.status()} ${response.url()}`));
}

export async function go(page, path, settle = 900) {
  await page.goto(BASE + path, { waitUntil: 'networkidle2', timeout: 30_000 }).catch(() => undefined);
  await sleep(settle);
}

/** A request made from inside the page, as the page would make it. */
export function api(page, method, url, body) {
  return page.evaluate(
    async (method, url, body) => {
      const response = await fetch(url, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      return { status: response.status, json, text: text.slice(0, 500) };
    },
    method,
    url,
    body,
  );
}

/** Clicks the first visible, enabled control whose text contains the words, as a person would. */
export async function click(page, words, selector = 'button, a, label, summary, [role="tab"]') {
  const handle = await page.evaluateHandle(
    (words, selector) =>
      [...document.querySelectorAll(selector)].find(
        (el) => el.getClientRects().length > 0 && !el.disabled && el.textContent.replace(/\s+/g, ' ').trim().toLowerCase().includes(words.toLowerCase()),
      ) ?? null,
    words,
    selector,
  );
  const element = handle.asElement();
  if (!element) throw new Error(`nothing to click: "${words}"`);
  await element.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await element.click();
  await sleep(700);
}

/** Types into the field whose label contains the words. Replaces what was there. */
export async function fill(page, label, value) {
  const handle = await page.evaluateHandle((label) => {
    const fields = [...document.querySelectorAll('input, textarea, select')].filter((el) => el.getClientRects().length > 0);
    const name = (el) => `${el.labels?.[0]?.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.placeholder ?? ''}`.toLowerCase();
    return fields.find((el) => name(el).includes(label.toLowerCase())) ?? null;
  }, label);
  const element = handle.asElement();
  if (!element) throw new Error(`no field labelled "${label}"`);
  await element.click({ count: 3 });
  await page.keyboard.press('Backspace');
  await element.type(String(value));
}

export const text = (page, selector = 'body') => page.evaluate((selector) => document.querySelector(selector)?.innerText ?? '', selector);
export const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
export const shot = (page, name, fullPage = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage });

/** Named checks, each pass or fail, and a summary at the end. */
export function checks(name) {
  const results = [];
  return {
    check(what, passed, detail = '') {
      results.push(!!passed);
      console.log(`${passed ? 'PASS' : 'FAIL'}  ${what}${passed || !detail ? '' : `  -> ${String(detail).slice(0, 300)}`}`);
    },
    finish() {
      const failed = results.filter((passed) => !passed).length;
      console.log(`\n${name}: ${results.length - failed} passed, ${failed} failed`);
      process.exitCode = failed ? 1 : 0;
    },
  };
}
