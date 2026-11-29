import { computeInsights, INSIGHT_MAX_POSTS, INSIGHT_WINDOW_DAYS, type AudienceInsights, type PostInput, type PostKind } from '@bidbrief/domain';
import type { Queryable } from './db';
import type { CreatorRow } from './rows';

/**
 * Where a creator's recent posts come from.
 *
 * In production this is the platform: the creator connects their TikTok or Instagram account and
 * authorises the app (OAuth), and the posts, counts and a sample of comments are read through the
 * platform's API for that account. The official APIs only return this for accounts that have
 * authorised the app; an arbitrary handle cannot be looked up. That implementation is NOT built.
 *
 * WHAT THIS DEMO DOES INSTEAD: `StoredPostSource` reads the same shape from two tables,
 * `creator_posts` and `post_comments`. The rows are seeded for the demo accounts, and a creator
 * can add, change and remove them by hand on their profile. Everything after this interface (the
 * measurement, the score, pricing) is the real thing and does not know the difference.
 */
export interface PostSource {
  /** The creator's posts inside the measurement window, newest first, each with its comment sample. */
  recentPosts(db: Queryable, creatorId: string, asOf: Date): Promise<PostInput[]>;
}

export interface PostRow {
  id: string;
  creator_id: string;
  posted_at: Date;
  kind: PostKind;
  caption: string;
  views: number;
  likes: number | null;
  comments_count: number;
  shares: number | null;
  duration_seconds: number;
  is_sponsored: boolean;
  created_at: Date;
}

export interface CommentRow {
  id: string;
  post_id: string;
  author_handle: string;
  author_followers: number | null;
  text: string;
  likes: number;
  posted_at: Date;
}

export class StoredPostSource implements PostSource {
  async recentPosts(db: Queryable, creatorId: string, asOf: Date): Promise<PostInput[]> {
    const { rows: posts } = await db.query<PostRow>(
      `SELECT * FROM creator_posts
        WHERE creator_id = $1 AND posted_at <= $2 AND posted_at >= $2::timestamptz - make_interval(days => $3)
        ORDER BY posted_at DESC LIMIT $4`,
      [creatorId, asOf, INSIGHT_WINDOW_DAYS, INSIGHT_MAX_POSTS],
    );
    if (posts.length === 0) return [];
    const { rows: comments } = await db.query<CommentRow>(
      'SELECT * FROM post_comments WHERE post_id = ANY($1::uuid[]) ORDER BY posted_at, id',
      [posts.map((post) => post.id)],
    );
    const byPost = new Map<string, CommentRow[]>();
    for (const comment of comments) byPost.set(comment.post_id, [...(byPost.get(comment.post_id) ?? []), comment]);
    return posts.map((post) => toPostInput(post, byPost.get(post.id) ?? []));
  }
}

export function toPostInput(post: PostRow, comments: CommentRow[]): PostInput {
  return {
    id: post.id,
    postedAt: post.posted_at,
    kind: post.kind,
    views: post.views,
    likes: post.likes,
    commentsCount: post.comments_count,
    shares: post.shares,
    isSponsored: post.is_sponsored,
    comments: comments.map((comment) => ({
      id: comment.id,
      authorHandle: comment.author_handle,
      authorFollowers: comment.author_followers,
      text: comment.text,
      postedAt: comment.posted_at,
    })),
  };
}

export const storedPosts = new StoredPostSource();

/** Reads a creator's posts and works out what they say. Writes nothing. */
export async function readInsights(db: Queryable, creator: CreatorRow, asOf: Date, source: PostSource = storedPosts): Promise<AudienceInsights> {
  const posts = await source.recentPosts(db, creator.id, asOf);
  return computeInsights({ platform: creator.platform, followers: creator.followers, audienceCountry: creator.audience_country }, posts, asOf);
}

/**
 * Measures a creator again and stores the outcome on their row. Called whenever their posts or
 * their follower count change.
 *
 * With enough recent posts, views and engagement are overwritten by the measurement and the row is
 * marked `measured`: from then on matching and pricing use measured figures. With too few, the
 * figures on the row stay as they are and the row is marked `self_reported`, which caps the
 * engagement bonus in pricing. Offers already made are not touched: an offer keeps the figures it
 * was made with.
 */
export async function measureCreator(
  db: Queryable,
  creator: CreatorRow,
  asOf: Date,
  source: PostSource = storedPosts,
): Promise<{ creator: CreatorRow; insights: AudienceInsights }> {
  const insights = await readInsights(db, creator, asOf, source);
  const { rows } = insights.enough
    ? await db.query<CreatorRow>(
        `UPDATE creators
            SET avg_views = $2, engagement_rate = $3, figures_source = 'measured', figures_measured_at = $4,
                figures_post_count = $5, quality_score = $6
          WHERE id = $1 RETURNING *`,
        [creator.id, insights.typicalViews, insights.engagementRate, asOf, insights.postCount, insights.score],
      )
    : await db.query<CreatorRow>(
        `UPDATE creators
            SET figures_source = 'self_reported', figures_measured_at = NULL, figures_post_count = $2, quality_score = NULL
          WHERE id = $1 RETURNING *`,
        [creator.id, insights.postCount],
      );
  return { creator: rows[0] as CreatorRow, insights };
}
