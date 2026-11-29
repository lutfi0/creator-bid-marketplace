import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app';
import { ask, configFromEnv, engineOf, getRequest, listRequests, requestView, suggestions, usage, type AssistantEvent } from '../assistant/service';
import { ApiError, notFound } from '../errors';
import * as store from '../store';

/**
 * Brio over HTTP. Asking is a POST whose answer arrives as a stream of events, so the page can
 * show what the assistant is looking at while it works and draw each result as it comes in.
 */

const advertiserParams = z.object({ id: z.uuid() });
const requestParams = z.object({ id: z.uuid(), requestId: z.uuid() });
const askInput = z.object({ prompt: z.string().trim().min(1).max(2000) });

export function registerAssistantRoutes(fastify: FastifyInstance, deps: Deps): void {
  const config = { ...configFromEnv(), ...(deps.assistant ?? {}) };

  const brand = async (id: string) => {
    const advertiser = await store.getAdvertiser(deps.pool, id);
    if (!advertiser) throw notFound('Advertiser');
    return advertiser;
  };

  /** Everything the page needs before the first request: the mode, the allowance, ideas, and the history. */
  fastify.get('/api/advertisers/:id/assistant', async (request) => {
    const { id } = advertiserParams.parse(request.params);
    await brand(id);
    const [used, ideas, history] = await Promise.all([usage(deps.pool, id, config), suggestions(deps.pool, id), listRequests(deps.pool, id)]);
    return {
      // "full" or "basic": what the assistant can do, not what it is made of.
      mode: engineOf(config) === 'model' ? 'full' : 'basic',
      usage: used,
      suggestions: ideas,
      history: history.map((row) => ({ id: row.id, prompt: row.prompt, status: row.status, createdAt: row.created_at })),
    };
  });

  fastify.get('/api/advertisers/:id/assistant/requests/:requestId', async (request) => {
    const { id, requestId } = requestParams.parse(request.params);
    const row = await getRequest(deps.pool, id, requestId);
    if (!row) throw notFound('Request');
    return requestView(row);
  });

  fastify.post('/api/advertisers/:id/assistant/requests', async (request, reply) => {
    const { id } = advertiserParams.parse(request.params);
    const { prompt } = askInput.parse(request.body);
    const advertiser = await brand(id);

    const used = await usage(deps.pool, id, config);
    if (used.remaining <= 0) {
      throw new ApiError(429, 'allowance_used', `You have used all ${used.allowance} requests included in your plan this month.`);
    }

    // From here the answer is a stream. Errors are sent as an event, not as a status code.
    reply.hijack();
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // nginx would otherwise hold the events back until the answer is complete.
      'x-accel-buffering': 'no',
    });
    const send = (event: AssistantEvent): void => {
      if (!reply.raw.writableEnded) reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      await ask(
        deps.pool,
        config,
        { db: deps.pool, advertiserId: id, advertiserCountry: advertiser.country, feeBps: deps.feeBps },
        { name: advertiser.name, country: advertiser.country },
        prompt,
        send,
        request.log,
      );
    } catch (error) {
      request.log.error({ err: error }, 'assistant request could not be stored');
      send({ type: 'error', message: 'Brio could not start this request. Try again.' });
    } finally {
      reply.raw.end();
    }
  });
}
