import { isoCountry } from '@bidbrief/domain';
import type { FastifyRequest } from 'fastify';

/**
 * The country a request comes from, as far as the network can tell.
 *
 * There are two honest sources, and this code only uses the first:
 *
 * 1. A header set by the edge in front of the app (Cloudflare's CF-IPCountry, Vercel's
 *    X-Vercel-IP-Country). It is only read when TRUSTED_GEO_HEADER names it, because a header is
 *    worth nothing unless a proxy you control sets it: anyone can send one.
 * 2. A geo-IP lookup. That means either a database file to keep current or sending every
 *    visitor's address to a third party. Neither is done here by default, for privacy;
 *    `GeoProvider` is the place to add one.
 *
 * A private or local address has no country. On a laptop, or behind the compose network, the
 * answer is therefore "not available" and the tax country rests on the profile. In demo mode the
 * checkout lets a tester name an IP country, so the mismatch path can be seen without a VPN.
 */

export interface GeoProvider {
  /** ISO country code for a public address, or null when unknown. */
  lookup(ip: string): Promise<string | null>;
}

export interface IpCountry {
  country: string | null;
  detail: string;
}

export interface GeoOptions {
  /** Name of the header a trusted proxy sets, lower case. Empty: no header is trusted. */
  trustedHeader?: string | null;
  provider?: GeoProvider | null;
  /** Whether a tester may name the country. Only in demo mode. */
  allowSimulation?: boolean;
}

export async function ipCountryOf(request: FastifyRequest, options: GeoOptions, simulated?: string | null): Promise<IpCountry> {
  if (simulated && options.allowSimulation) {
    // DEMO BYPASS: a tester chose this country on the checkout page. Never available when demo
    // access is off, and always recorded as simulated in the stored evidence.
    return { country: isoCountry(simulated), detail: `Network location simulated by the tester (demo mode): ${isoCountry(simulated)}` };
  }

  const header = options.trustedHeader?.toLowerCase();
  if (header) {
    const value = request.headers[header];
    const code = (Array.isArray(value) ? value[0] : value)?.trim().toUpperCase();
    // Cloudflare sends XX for unknown and T1 for Tor.
    if (code && /^[A-Z]{2}$/.test(code) && code !== 'XX') return { country: isoCountry(code), detail: `Network location from the ${header} header` };
  }

  const ip = request.ip;
  if (isPrivateAddress(ip)) return { country: null, detail: 'Local or private network address: no location' };

  if (options.provider) {
    const found = await options.provider.lookup(ip).catch(() => null);
    if (found) return { country: isoCountry(found), detail: 'Network location from a geo-IP lookup' };
  }
  return { country: null, detail: 'Network location not available (no geo-IP source configured)' };
}

export function isPrivateAddress(ip: string): boolean {
  const address = ip.replace(/^::ffff:/, '');
  if (address === '::1' || address === 'localhost' || address.startsWith('fc') || address.startsWith('fd') || address.startsWith('fe80')) return true;
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}
