import websocket from '@fastify/websocket';
import type { Ledger, MarketEvent, PaymentProvider, Pool } from '@bidbrief/infra';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { ZodError } from 'zod';
import { ApiError } from './errors';
import type { GeoProvider } from './services/geo';
import { registerAdvertiserRoutes } from './routes/advertiser';
import { installGuestMode } from './guest';
import { registerCreatorRoutes } from './routes/creator';
import { registerDeliveryRoutes } from './routes/delivery';
import { registerAssistantRoutes } from './routes/assistant';
import type { AssistantConfig } from './assistant/service';
import { registerDirectRoutes } from './routes/direct';
import { registerDirectoryRoutes } from './routes/directory';
import { registerWatchRoutes } from './routes/watch';
import { registerPaymentRoutes } from './routes/payments';
import { registerInsightRoutes } from './routes/insights';

export interface Deps {
  pool: Pool;
  ledger: Ledger;
  /** Platform fee applied to new campaigns, in basis points. */
  feeBps: number;
  /** The assistant's settings. Defaults come from ASSISTANT_API_KEY, ASSISTANT_MODEL and ASSISTANT_MONTHLY_REQUESTS. */
  assistant?: AssistantConfig;
  /** The demo shortcuts: "skip payment" and a simulated country on the checkout. From DEMO_ACCESS. */
  demoAccess?: boolean;
  /** Who takes the money for a campaign. Without one, a published campaign opens unpaid-for at once. */
  payments?: PaymentProvider | null;
  /** Name of a header a trusted proxy sets with the visitor's country. From TRUSTED_GEO_HEADER. */
  geoHeader?: string | null;
  /** A geo-IP source for public addresses. None by default. */
  geo?: GeoProvider | null;
  /** How many proxies in front add the visitor's address. From TRUSTED_PROXY_HOPS. */
  proxyHops?: number;
  /** Where uploaded videos go and how large one may be. Defaults come from UPLOAD_DIR and UPLOAD_MAX_MB. */
  uploads?: { dir?: string; maxBytes?: number };
}

export interface App {
  fastify: FastifyInstance;
  /** Sends an event to every connected browser. */
  broadcast: (event: MarketEvent) => void;
}

export async function buildApp(deps: Deps, logger: FastifyBaseLogger | boolean = false): Promise<App> {
  const fastify = Fastify({
    ...(typeof logger === 'boolean' ? { logger } : { loggerInstance: logger }),
    // Requests are small JSON documents. The largest carries a profile picture, shrunk by the app
    // to a few kilobytes and capped at 200,000 characters. Anything larger is a mistake or an attack.
    bodyLimit: 512 * 1024,
    // The web server in front adds the visitor's address as the last forwarded one. Without this,
    // every visitor would look like that server, and no location could be told.
    // The first `proxyHops` addresses, counted from the connection, are our own proxies.
    trustProxy: (_address: string, hop: number) => hop < (deps.proxyHops ?? 0),
  });
  const sockets = new Set<WebSocket>();

  fastify.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message, details: error.details } });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'invalid_request',
          message: 'Some fields are missing or not valid.',
          details: error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
        },
      });
    }
    const pgError = error as { code?: string; constraint?: string; statusCode?: number };
    // A handle is unique per platform; the first constraint name covers the whole marketplace.
    if (pgError.code === '23505' && (pgError.constraint === 'creators_platform_handle_key' || pgError.constraint === 'creators_handle_key')) {
      return reply.status(409).send({ error: { code: 'handle_taken', message: 'That handle is already in use on this platform.' } });
    }
    // A NUL byte or a broken character that the database refuses is the sender's mistake.
    if (pgError.code === '22021' || pgError.code === '22P05') {
      return reply.status(400).send({ error: { code: 'invalid_text', message: 'The text contains a character that cannot be stored. Remove it and try again.' } });
    }
    if (pgError.statusCode && pgError.statusCode < 500) {
      return reply.status(pgError.statusCode).send({ error: { code: 'bad_request', message: (error as Error).message } });
    }
    request.log.error({ err: error }, 'request failed');
    return reply.status(500).send({ error: { code: 'internal', message: 'Something went wrong on our side.' } });
  });

  await fastify.register(websocket);
  fastify.get('/api/ws', { websocket: true }, (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
  });

  fastify.get('/api/health', async (_request, reply) => {
    try {
      await deps.pool.query('SELECT 1');
      return { ok: true };
    } catch {
      return reply.status(503).send({ ok: false });
    }
  });

  // First, so it stands in front of every route registered after it.
  installGuestMode(fastify);
  registerPaymentRoutes(fastify, deps);
  registerDirectoryRoutes(fastify, deps);
  registerAdvertiserRoutes(fastify, deps);
  registerCreatorRoutes(fastify, deps);
  registerDirectRoutes(fastify, deps);
  registerWatchRoutes(fastify, deps);
  registerAssistantRoutes(fastify, deps);
  registerInsightRoutes(fastify, deps);
  await registerDeliveryRoutes(fastify, deps);

  return {
    fastify,
    broadcast: (event) => {
      const message = JSON.stringify(event);
      for (const socket of sockets) {
        if (socket.readyState === socket.OPEN) socket.send(message);
      }
    },
  };
}
