import { POST_KINDS } from '@bidbrief/domain';
import { measureCreator, readInsights, withTransaction, type Client, type CommentRow, type CreatorRow, type PostRow, type Queryable } from '@bidbrief/infra';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app';
import { invalid, notFound } from '../errors';
import { idParam } from '../schemas';
import * as store from '../store';
import { creatorView } from '../views';

/**
 * Audience insights and the posts they are measured from.
 *
 * Reading the insights of a creator is open to both sides: a brand sees them on the creator's
 * profile, the creator on their own. The posts themselves belong to the creator.
 *
 * THE POSTS ARE ENTERED BY HAND IN THIS DEMO. A real marketplace reads them from the platform once
 * the creator has connected their account (see `PostSource` in @bidbrief/infra). The routes that
 * add, change and remove posts and comments exist so that the measurement can be tried with any
 * data; with a platform connection they would be replaced by a sync and would not be offered.
 */

const postParams = z.object({ id: z.uuid(), postId: z.uuid() });
const commentParams = z.object({ id: z.uuid(), postId: z.uuid(), commentId: z.uuid() });
const count = z.int().min(0).max(2_000_000_000);

const postInput = z.object({
  postedAt: z.iso.datetime({ offset: true }),
  kind: z.enum(POST_KINDS),
  caption: z.string().trim().max(300).default(''),
  views: count,
  /** Null when like counts are hidden. */
  likes: count.nullable(),
  commentsCount: count,
  /** Null when the platform does not show shares. */
  shares: count.nullable(),
  durationSeconds: z.int().min(1).max(3600).default(30),
  isSponsored: z.boolean().default(false),
});

const commentInput = z.object({
  authorHandle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._]{1,40}$/, 'Use lowercase letters, digits, dots or underscores.'),
  authorFollowers: count.nullable().default(null),
  text: z.string().trim().min(1).max(500),
  postedAt: z.iso.datetime({ offset: true }).optional(),
});

function commentView(row: CommentRow) {
  return { id: row.id, authorHandle: row.author_handle, authorFollowers: row.author_followers, text: row.text, postedAt: row.posted_at };
}

function postView(row: PostRow, comments: CommentRow[]) {
  return {
    id: row.id,
    postedAt: row.posted_at,
    kind: row.kind,
    caption: row.caption,
    views: row.views,
    likes: row.likes,
    commentsCount: row.comments_count,
    shares: row.shares,
    durationSeconds: row.duration_seconds,
    isSponsored: row.is_sponsored,
    comments: comments.map(commentView),
  };
}

/** The database clock, like every other "now" in the app. */
async function dbNow(db: Queryable): Promise<Date> {
  const { rows } = await db.query<{ now: Date }>('SELECT now() AS now');
  return (rows[0] as { now: Date }).now;
}

async function requireCreator(db: Queryable, id: string): Promise<CreatorRow> {
  const creator = await store.getCreator(db, id);
  if (!creator) throw notFound('Creator');
  return creator;
}

async function requirePost(db: Queryable, creatorId: string, postId: string): Promise<PostRow> {
  const { rows } = await db.query<PostRow>('SELECT * FROM creator_posts WHERE id = $1 AND creator_id = $2', [postId, creatorId]);
  if (!rows[0]) throw notFound('Post');
  return rows[0];
}

/** After any change to the posts: measure again and answer with the creator as they now stand. */
async function remeasured(client: Client, creatorId: string) {
  const creator = await requireCreator(client, creatorId);
  const result = await measureCreator(client, creator, await dbNow(client));
  return { creator: creatorView(result.creator), insights: result.insights };
}

export function registerInsightRoutes(fastify: FastifyInstance, deps: Deps): void {
  /** What a creator's recent posts say, for anyone looking at their profile. */
  fastify.get('/api/insights/creators/:id', async (request) => {
    const creator = await requireCreator(deps.pool, idParam.parse(request.params).id);
    return readInsights(deps.pool, creator, await dbNow(deps.pool));
  });

  /** The creator's own posts with their comment samples, newest first. */
  fastify.get('/api/creators/:id/posts', async (request) => {
    const { id } = idParam.parse(request.params);
    await requireCreator(deps.pool, id);
    const { rows: posts } = await deps.pool.query<PostRow>('SELECT * FROM creator_posts WHERE creator_id = $1 ORDER BY posted_at DESC LIMIT 200', [id]);
    const { rows: comments } = await deps.pool.query<CommentRow>(
      'SELECT * FROM post_comments WHERE post_id = ANY($1::uuid[]) ORDER BY posted_at, id',
      [posts.map((post) => post.id)],
    );
    return posts.map((post) => postView(post, comments.filter((comment) => comment.post_id === post.id)));
  });

  fastify.post('/api/creators/:id/posts', async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const input = postInput.parse(request.body);
    const result = await withTransaction(deps.pool, async (client) => {
      await requireCreator(client, id);
      await refuseFuture(client, input.postedAt);
      const { rows } = await client.query<PostRow>(
        `INSERT INTO creator_posts (creator_id, posted_at, kind, caption, views, likes, comments_count, shares, duration_seconds, is_sponsored)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [id, input.postedAt, input.kind, input.caption, input.views, input.likes, input.commentsCount, input.shares, input.durationSeconds, input.isSponsored],
      );
      return { post: postView(rows[0] as PostRow, []), ...(await remeasured(client, id)) };
    });
    return reply.status(201).send(result);
  });

  fastify.put('/api/creators/:id/posts/:postId', async (request) => {
    const { id, postId } = postParams.parse(request.params);
    const input = postInput.parse(request.body);
    return withTransaction(deps.pool, async (client) => {
      await requirePost(client, id, postId);
      await refuseFuture(client, input.postedAt);
      const { rows } = await client.query<PostRow>(
        `UPDATE creator_posts
            SET posted_at = $2, kind = $3, caption = $4, views = $5, likes = $6, comments_count = $7, shares = $8,
                duration_seconds = $9, is_sponsored = $10
          WHERE id = $1 RETURNING *`,
        [postId, input.postedAt, input.kind, input.caption, input.views, input.likes, input.commentsCount, input.shares, input.durationSeconds, input.isSponsored],
      );
      const { rows: comments } = await client.query<CommentRow>('SELECT * FROM post_comments WHERE post_id = $1 ORDER BY posted_at, id', [postId]);
      return { post: postView(rows[0] as PostRow, comments), ...(await remeasured(client, id)) };
    });
  });

  fastify.delete('/api/creators/:id/posts/:postId', async (request) => {
    const { id, postId } = postParams.parse(request.params);
    return withTransaction(deps.pool, async (client) => {
      await requirePost(client, id, postId);
      await client.query('DELETE FROM creator_posts WHERE id = $1', [postId]);
      return remeasured(client, id);
    });
  });

  /** Adds one comment to the sample under a post. */
  fastify.post('/api/creators/:id/posts/:postId/comments', async (request, reply) => {
    const { id, postId } = postParams.parse(request.params);
    const input = commentInput.parse(request.body);
    const result = await withTransaction(deps.pool, async (client) => {
      const post = await requirePost(client, id, postId);
      const now = await dbNow(client);
      const postedAt = input.postedAt ? new Date(input.postedAt) : new Date(Math.min(now.getTime(), post.posted_at.getTime() + 3_600_000));
      if (postedAt.getTime() > now.getTime()) throw invalid('in_the_future', 'A comment cannot be dated in the future.');
      const { rows } = await client.query<CommentRow>(
        `INSERT INTO post_comments (post_id, author_handle, author_followers, text, posted_at) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [postId, input.authorHandle, input.authorFollowers, input.text, postedAt],
      );
      // The post's own count can never be below the number of comments sampled from it.
      await client.query(
        'UPDATE creator_posts SET comments_count = GREATEST(comments_count, (SELECT count(*)::int FROM post_comments WHERE post_id = $1)) WHERE id = $1',
        [postId],
      );
      return { comment: commentView(rows[0] as CommentRow), ...(await remeasured(client, id)) };
    });
    return reply.status(201).send(result);
  });

  fastify.delete('/api/creators/:id/posts/:postId/comments/:commentId', async (request) => {
    const { id, postId, commentId } = commentParams.parse(request.params);
    return withTransaction(deps.pool, async (client) => {
      await requirePost(client, id, postId);
      const removed = await client.query('DELETE FROM post_comments WHERE id = $1 AND post_id = $2', [commentId, postId]);
      if (removed.rowCount === 0) throw notFound('Comment');
      return remeasured(client, id);
    });
  });
}

async function refuseFuture(db: Queryable, postedAt: string): Promise<void> {
  const now = await dbNow(db);
  if (new Date(postedAt).getTime() > now.getTime() + 60_000) throw invalid('in_the_future', 'A post cannot be dated in the future.');
}
