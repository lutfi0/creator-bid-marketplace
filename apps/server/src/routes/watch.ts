import {
  announce,
  brandFocus,
  createReport,
  loadHistory,
  risingCreators,
  toReportCreator,
  type CreatorRow,
  type ReportRow,
} from '@bidbrief/infra';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app';
import { notFound } from '../errors';
import * as store from '../store';

/**
 * The watchlist, the trends read from creators' dated figures, and the reports written from both.
 * All of it belongs to one brand: what a brand follows is nobody else's business, the creator's
 * included.
 */

const advertiserParams = z.object({ id: z.uuid() });
const creatorParams = z.object({ id: z.uuid(), creatorId: z.uuid() });

function reportView(row: ReportRow) {
  return { id: row.id, trigger: row.trigger, periodStart: row.period_start, periodEnd: row.period_end, createdAt: row.created_at, content: row.content };
}

export function registerWatchRoutes(fastify: FastifyInstance, deps: Deps): void {
  const brand = async (id: string) => {
    const advertiser = await store.getAdvertiser(deps.pool, id);
    if (!advertiser) throw notFound('Advertiser');
    return advertiser;
  };

  /** Who the brand follows, each with their trend, newest follow first. `ids` is for marking stars elsewhere. */
  fastify.get('/api/advertisers/:id/watchlist', async (request) => {
    const { id } = advertiserParams.parse(request.params);
    await brand(id);
    const { rows } = await deps.pool.query<CreatorRow & { followed_at: Date }>(
      `SELECT c.*, w.created_at AS followed_at FROM watchlist w JOIN creators c ON c.id = w.creator_id
        WHERE w.advertiser_id = $1 ORDER BY w.created_at DESC`,
      [id],
    );
    const history = await loadHistory(deps.pool, rows.map((row) => row.id));
    return {
      ids: rows.map((row) => row.id),
      creators: rows.map((row) => ({ ...toReportCreator(row, history.get(row.id) ?? []), followedAt: row.followed_at })),
    };
  });

  fastify.put('/api/advertisers/:id/watchlist/:creatorId', async (request, reply) => {
    const { id, creatorId } = creatorParams.parse(request.params);
    await brand(id);
    if (!(await store.getCreator(deps.pool, creatorId))) throw notFound('Creator');
    await deps.pool.query('INSERT INTO watchlist (advertiser_id, creator_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, creatorId]);
    await announce(deps.pool, 'watchlist');
    return reply.status(204).send();
  });

  fastify.delete('/api/advertisers/:id/watchlist/:creatorId', async (request, reply) => {
    const { id, creatorId } = creatorParams.parse(request.params);
    await brand(id);
    await deps.pool.query('DELETE FROM watchlist WHERE advertiser_id = $1 AND creator_id = $2', [id, creatorId]);
    await announce(deps.pool, 'watchlist');
    return reply.status(204).send();
  });

  /** One creator's trend and dated figures, for the profile a brand sees. */
  fastify.get('/api/advertisers/:id/trends/:creatorId', async (request) => {
    const { id, creatorId } = creatorParams.parse(request.params);
    await brand(id);
    const creator = await store.getCreator(deps.pool, creatorId);
    if (!creator) throw notFound('Creator');
    const [history, followed] = await Promise.all([
      loadHistory(deps.pool, [creatorId]),
      deps.pool.query('SELECT 1 FROM watchlist WHERE advertiser_id = $1 AND creator_id = $2', [id, creatorId]),
    ]);
    return { ...toReportCreator(creator, history.get(creatorId) ?? []), followed: (followed.rowCount ?? 0) > 0 };
  });

  /** Creators who are rising, near what the brand usually does. `scope=all` drops that restriction. */
  fastify.get('/api/advertisers/:id/rising', async (request) => {
    const { id } = advertiserParams.parse(request.params);
    await brand(id);
    const scope = z.object({ scope: z.enum(['focus', 'all']).default('focus') }).parse(request.query).scope;
    const focus = await brandFocus(deps.pool, id);
    const creators = await risingCreators(deps.pool, scope === 'all' ? { limit: 12 } : { genres: focus.genres, markets: focus.markets, limit: 12 });
    return { focus, scope, creators };
  });

  fastify.get('/api/advertisers/:id/reports', async (request) => {
    const { id } = advertiserParams.parse(request.params);
    await brand(id);
    const { rows } = await deps.pool.query<ReportRow>(
      `SELECT id, advertiser_id, trigger, to_char(period_start, 'YYYY-MM-DD') AS period_start,
              to_char(period_end, 'YYYY-MM-DD') AS period_end, content, created_at
         FROM brand_reports WHERE advertiser_id = $1 ORDER BY created_at DESC LIMIT 12`,
      [id],
    );
    return rows.map(reportView);
  });

  /** "Create report now": the same report the scheduled job writes, from today's data. */
  fastify.post('/api/advertisers/:id/reports', async (request, reply) => {
    const { id } = advertiserParams.parse(request.params);
    await brand(id);
    return reply.status(201).send(reportView(await createReport(deps.pool, id, 'manual')));
  });
}
