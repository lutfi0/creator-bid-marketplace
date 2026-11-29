import { CAMPAIGN_TYPES, CURRENCIES } from '@bidbrief/domain';
import { announce, dispatchOutbox, publish, withTransaction, type Client } from '@bidbrief/infra';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app';
import * as direct from '../services/direct';
import { notFound } from '../errors';
import * as store from '../store';

/**
 * Direct offers, from both sides. The rules are in `services/direct.ts`; this file is addresses and shapes.
 *
 * Every address carries the account it belongs to, like the rest of the API, and an offer that
 * belongs to somebody else is answered with "not found".
 */

const advertiserParams = z.object({ id: z.uuid() });
const advertiserOfferParams = z.object({ id: z.uuid(), offerId: z.uuid() });
const creatorParams = z.object({ id: z.uuid() });
const creatorOfferParams = z.object({ id: z.uuid(), offerId: z.uuid() });

const moneyMinor = z.int().positive().max(1_000_000_00);

const offerInput = z.object({
  creatorId: z.uuid(),
  title: z.string().trim().min(3).max(120),
  brief: z.string().trim().min(10).max(2000),
  type: z.enum(CAMPAIGN_TYPES).default('product'),
  currency: z.enum(CURRENCIES),
  feeMinor: moneyMinor,
  /** From one minute, so the expiry can be watched in a demo, to thirty days. */
  answerInSeconds: z.int().min(60).max(30 * 24 * 3600),
});

const quoteQuery = z.object({ creatorId: z.uuid(), currency: z.enum(CURRENCIES).optional() });
const counterInput = z.object({ amountMinor: moneyMinor, note: z.string().trim().max(500).optional() });
const declineInput = z.object({ reason: z.string().trim().max(500).optional() }).optional();

export function registerDirectRoutes(fastify: FastifyInstance, deps: Deps): void {
  /** Runs one decision in a transaction and turns "not yours" into the usual 404. */
  const decide = async <T>(work: (client: Client) => Promise<T>): Promise<T> => {
    try {
      return await withTransaction(deps.pool, work);
    } catch (error) {
      if (error instanceof direct.NotFound) throw notFound('Offer');
      throw error;
    }
  };

  /** After a deal is agreed: tell open pages, and book it now if the ledger is reachable. */
  const afterAgreement = async (campaignId: string | null): Promise<void> => {
    await announce(deps.pool, 'direct-offers');
    if (!campaignId) return;
    await publish(deps.pool, { type: 'campaign.closed', campaignId });
    void dispatchOutbox(deps.pool, deps.ledger, 5)
      .then((result) => Promise.all(result.campaignIds.map((id) => publish(deps.pool, { type: 'campaign.funded', campaignId: id }))))
      .catch(() => undefined);
  };

  const view = async (offerId: string) => {
    const offer = await direct.getOffer(deps.pool, offerId);
    if (!offer) throw notFound('Offer');
    return offer;
  };

  /* ---------- Brand ---------- */

  fastify.get('/api/advertisers/:id/direct-offers', async (request) => {
    const { id } = advertiserParams.parse(request.params);
    if (!(await store.getAdvertiser(deps.pool, id))) throw notFound('Advertiser');
    return (await direct.listForAdvertiser(deps.pool, id)).map(direct.brandOfferView);
  });

  /** What a fair fee for this creator would be, with the working, before the brand names one. */
  fastify.get('/api/advertisers/:id/direct-offers/quote', async (request) => {
    const { id } = advertiserParams.parse(request.params);
    const query = quoteQuery.parse(request.query);
    const [advertiser, creator] = await Promise.all([store.getAdvertiser(deps.pool, id), store.getCreator(deps.pool, query.creatorId)]);
    if (!advertiser) throw notFound('Advertiser');
    if (!creator) throw notFound('Creator');
    const currency = query.currency ?? (advertiser.country === 'US' ? 'USD' : 'EUR');
    return direct.fairFee(creator, currency, deps.feeBps);
  });

  fastify.post('/api/advertisers/:id/direct-offers', async (request, reply) => {
    const { id } = advertiserParams.parse(request.params);
    const input = offerInput.parse(request.body);
    const [advertiser, creator] = await Promise.all([store.getAdvertiser(deps.pool, id), store.getCreator(deps.pool, input.creatorId)]);
    if (!advertiser) throw notFound('Advertiser');
    if (!creator) throw notFound('Creator');

    const offer = await withTransaction(deps.pool, (client) => direct.createOffer(client, id, creator, input, deps.feeBps));
    await announce(deps.pool, 'direct-offers');
    return reply.status(201).send(direct.brandOfferView(await view(offer.id)));
  });

  fastify.post('/api/advertisers/:id/direct-offers/:offerId/accept-counter', async (request) => {
    const { id, offerId } = advertiserOfferParams.parse(request.params);
    const offer = await decide((client) => direct.acceptCounter(client, offerId, id));
    await afterAgreement(offer.campaign_id);
    return direct.brandOfferView(await view(offerId));
  });

  fastify.post('/api/advertisers/:id/direct-offers/:offerId/decline-counter', async (request) => {
    const { id, offerId } = advertiserOfferParams.parse(request.params);
    const body = declineInput.parse(request.body ?? undefined);
    await decide((client) => direct.declineCounter(client, offerId, id, body?.reason || null));
    await announce(deps.pool, 'direct-offers');
    return direct.brandOfferView(await view(offerId));
  });

  fastify.post('/api/advertisers/:id/direct-offers/:offerId/withdraw', async (request) => {
    const { id, offerId } = advertiserOfferParams.parse(request.params);
    await decide((client) => direct.withdraw(client, offerId, id));
    await announce(deps.pool, 'direct-offers');
    return direct.brandOfferView(await view(offerId));
  });

  /* ---------- Creator ---------- */

  fastify.get('/api/creators/:id/direct-offers', async (request) => {
    const { id } = creatorParams.parse(request.params);
    const creator = await store.getCreator(deps.pool, id);
    if (!creator) throw notFound('Creator');
    const offers = await direct.listForCreator(deps.pool, id);
    return offers.map((offer) => direct.creatorOfferView(offer, direct.fairFee(creator, offer.currency, offer.fee_bps)));
  });

  const creatorView = async (creatorId: string, offerId: string) => {
    const [creator, offer] = await Promise.all([store.getCreator(deps.pool, creatorId), view(offerId)]);
    return direct.creatorOfferView(offer, creator ? direct.fairFee(creator, offer.currency, offer.fee_bps) : null);
  };

  fastify.post('/api/creators/:id/direct-offers/:offerId/accept', async (request) => {
    const { id, offerId } = creatorOfferParams.parse(request.params);
    const offer = await decide((client) => direct.acceptByCreator(client, offerId, id));
    await afterAgreement(offer.campaign_id);
    return creatorView(id, offerId);
  });

  fastify.post('/api/creators/:id/direct-offers/:offerId/counter', async (request) => {
    const { id, offerId } = creatorOfferParams.parse(request.params);
    const { amountMinor, note } = counterInput.parse(request.body);
    await decide((client) => direct.counter(client, offerId, id, amountMinor, note || null));
    await announce(deps.pool, 'direct-offers');
    return creatorView(id, offerId);
  });

  fastify.post('/api/creators/:id/direct-offers/:offerId/decline', async (request) => {
    const { id, offerId } = creatorOfferParams.parse(request.params);
    const body = declineInput.parse(request.body ?? undefined);
    await decide((client) => direct.declineByCreator(client, offerId, id, body?.reason || null));
    await announce(deps.pool, 'direct-offers');
    return creatorView(id, offerId);
  });
}
