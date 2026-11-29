import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signing and checking of payment webhooks, the way payment providers do it: the sender puts a
 * timestamp and an HMAC of "timestamp.body" in a header, and the receiver recomputes it with the
 * shared secret. A message that was changed on the way, or that is replayed much later, fails.
 *
 * This file imports nothing but node:crypto, so the simulated provider can use it without
 * dragging in the database code.
 */

export const WEBHOOK_SIGNATURE_HEADER = 'paysim-signature';
/** How old a signed message may be, in seconds. */
const TOLERANCE_SECONDS = 300;

export function signWebhook(body: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
  return `t=${nowSeconds},v1=${digest(`${nowSeconds}.${body}`, secret)}`;
}

export function verifyWebhook(body: string, header: string | undefined, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((part) => part.trim().split('=') as [string, string]));
  const timestamp = Number(parts['t']);
  const given = parts['v1'];
  if (!Number.isFinite(timestamp) || !given) return false;
  if (Math.abs(nowSeconds - timestamp) > TOLERANCE_SECONDS) return false;

  const expected = Buffer.from(digest(`${timestamp}.${body}`, secret), 'hex');
  const actual = Buffer.from(given, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function digest(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}
