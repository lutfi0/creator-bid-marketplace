import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiError } from './errors';

/**
 * Looking around without changing anything.
 *
 * There is no sign-in: whoever opens the app picks who to act as. "Guest" is the third choice, for
 * someone who wants to see every page and leave it as it was. The app marks that choice with a
 * cookie, and the server refuses changes from a request that carries it.
 *
 * This keeps a visitor from changing things by accident. It is not access control: anyone who can
 * reach the app can choose to act as anybody.
 */

export const GUEST_COOKIE = 'bidbrief_guest';

export const isGuestRequest = (request: FastifyRequest): boolean =>
  (request.headers.cookie ?? '').split(';').some((part) => part.trim() === `${GUEST_COOKIE}=1`);

/** A POST that computes and stores nothing, so a guest may send it. */
const GUEST_MAY_POST = ['/api/campaigns/preview'];

export function installGuestMode(fastify: FastifyInstance): void {
  fastify.addHook('preHandler', async (request) => {
    // Decided by the route the router matched, never by the raw address, which can be spelled many ways.
    const route = request.routeOptions.url;
    if (!route || request.method === 'GET' || request.method === 'HEAD' || GUEST_MAY_POST.includes(route)) return;
    // The payment provider's signed reports are not a visitor's changes.
    if (route.startsWith('/api/webhooks/')) return;
    if (isGuestRequest(request)) {
      throw new ApiError(403, 'read_only', 'You are looking around as a guest, so nothing can be changed. Choose a creator or a brand to try this.');
    }
  });
}
