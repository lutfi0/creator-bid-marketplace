import type { AudienceInsights, PostKind } from '@bidbrief/domain';
import type { Creator } from './models';

/** A comment in the sample under a post. */
export interface PostComment {
  id: string;
  authorHandle: string;
  authorFollowers: number | null;
  text: string;
  postedAt: string;
}

/** One of a creator's posts, as the measurement reads it. */
export interface CreatorPost {
  id: string;
  postedAt: string;
  kind: PostKind;
  caption: string;
  views: number;
  /** Null when like counts are hidden. */
  likes: number | null;
  commentsCount: number;
  /** Null when the platform does not show shares. */
  shares: number | null;
  durationSeconds: number;
  isSponsored: boolean;
  comments: PostComment[];
}

export type CreatorPostInput = Omit<CreatorPost, 'id' | 'comments'>;
export type PostCommentInput = Pick<PostComment, 'authorHandle' | 'authorFollowers' | 'text'>;

/** Every change to the posts answers with the creator and the insights as they now stand. */
export interface Remeasured {
  creator: Creator;
  insights: AudienceInsights;
}
