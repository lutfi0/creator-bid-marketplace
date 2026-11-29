import { followerTier, type FollowerTierId } from './benchmarks';
import type { Market, Platform } from './types';

/**
 * Audience insights: what a creator's recent posts say about their reach and about how real the
 * engagement on them is.
 *
 * Two things come out of it.
 *
 * 1. Measured figures (typical views, engagement rate). When there are enough posts these replace
 *    what the creator typed, and matching and pricing use them.
 * 2. An audience quality score from 0 to 100 with the evidence behind it. It is shown to brands
 *    and to the creator. It does not move the price: the price follows views and engagement, the
 *    score explains how much to trust them.
 *
 * Everything here is a rule a person can read. There is no trained model, so every flag can be
 * traced to the posts and comments that caused it.
 *
 * The thresholds are screening heuristics. Public guidance agrees on the signals (stock comments,
 * emoji-only sections, the same accounts under every post, likes with nobody talking) and does
 * not agree on numbers: the sources are vendor and agency articles without a shared study behind
 * them. Where a number is taken from one of them it says so; the rest are this project's choices.
 *
 *   Influencer Marketing Hub, bot farm detection checklist for Instagram and TikTok
 *     https://influencermarketinghub.com/bot-farm-detection-checklist-for-instagram-tiktok/
 *   CreatorIQ, the influencer marketer's guide to spotting audience fraud
 *     https://www.creatoriq.com/blog/spotting-follower-fraud
 *   Influencity, fake engagement vs real influence
 *     https://influencity.com/blog/en/fake-engagement-vs-real-influence
 *   Shortimize, how to tell if an influencer has fake engagement
 *     https://www.shortimize.com/blog/how-to-tell-if-an-influencer-has-fake-engagement
 *   Dash Social, 2026 TikTok benchmark report (view-based engagement rates)
 *     https://www.dashsocial.com/social-media-benchmarks/tiktok
 */

/* ------------------------------------------------------------------ constants */

/** Posts older than this say little about what the next post will do. */
export const INSIGHT_WINDOW_DAYS = 90;
/** At most this many posts are read, newest first. */
export const INSIGHT_MAX_POSTS = 30;
/**
 * Fewer posts than this and nothing is measured. With eight posts the middle half of the views is
 * four posts wide, the least that makes a range worth showing.
 */
export const INSIGHT_MIN_POSTS = 8;
/** A post this many days old counts half as much as one posted today. */
export const RECENCY_HALF_LIFE_DAYS = 45;
/**
 * A post with more than this many times the creator's median views is treated as a viral
 * outlier: reported as upside, never as what to expect. Three is this project's choice; it is
 * far enough out that a good week does not qualify.
 */
export const VIRAL_MULTIPLE = 3;

/**
 * Typical views per post as a share of followers, by platform and follower tier.
 *
 * ASSUMPTION. Public reports publish engagement rates by tier, not view rates, so there is no
 * source to cite for these. They follow the one pattern every report agrees on: the rate falls as
 * the account grows, and short video on TikTok reaches further past the follower base than Reels.
 * They only shape one line of the score, never the price.
 */
export const TIER_VIEW_RATE: Record<Platform, Record<FollowerTierId, number>> = {
  tiktok: { nano: 0.6, micro: 0.45, mid: 0.38, macro: 0.34, mega: 0.3 },
  instagram: { nano: 0.45, micro: 0.34, mid: 0.3, macro: 0.26, mega: 0.22 },
};

/** What kind of video a post is. It decides how much talk under it is normal. */
export const POST_KINDS = ['review', 'tutorial', 'lifestyle', 'comedy', 'music', 'other'] as const;
export type PostKind = (typeof POST_KINDS)[number];

/**
 * Comments per 1,000 views that count as a healthy conversation, by kind of post.
 *
 * A funny clip or a song can be watched half a million times without anyone needing to say
 * anything, and that is not a weakness. A review or a tutorial that nobody asks a question under
 * is. So each kind is judged against its own bar. The bars are this project's choice, set so that
 * a view-based comment rate around a tenth of typical engagement (Dash Social puts view-based
 * engagement on TikTok near 4%) passes for content that invites talk.
 */
export const EXPECTED_COMMENTS_PER_1000: Record<PostKind, number> = {
  review: 3,
  tutorial: 3,
  lifestyle: 1.5,
  other: 1.5,
  comedy: 0.5,
  music: 0.4,
};

/**
 * Likes per comment-or-share, used only when a creator hides like counts on every post and there
 * is nothing of their own to estimate from. Shortimize calls 100 likes per comment the point
 * where an audience looks passive; healthy accounts sit well under it. Forty is a cautious middle,
 * and the result is marked as an estimate with lower confidence.
 */
export const FALLBACK_LIKES_PER_INTERACTION = 40;

/** Likes above this share of views cannot come from the people who watched. */
export const IMPLAUSIBLE_LIKE_RATE = 0.3;
/** Likes per comment above which an audience likes without talking (Shortimize: 100 to 1). */
export const PASSIVE_LIKES_PER_COMMENT = 100;
/** An account with fewer followers than this is counted as empty. */
export const EMPTY_ACCOUNT_FOLLOWERS = 10;
/** Share of sampled comments from empty accounts that raises a flag. */
export const EMPTY_ACCOUNT_SHARE = 0.4;
/** The same text this many times in one creator's sample is a repeat, not a coincidence. */
export const REPEAT_COUNT = 3;
/** Comments under one post inside this many minutes of each other form a burst. */
export const BURST_MINUTES = 5;
/** Share of a post's sampled comments inside one burst that raises a flag. */
export const BURST_SHARE = 0.6;
/** An author under this share of the creator's posts is a regular; several of them are a pod. */
export const POD_POST_SHARE = 0.6;
export const POD_MIN_AUTHORS = 3;
/** Share of all sampled comments written by pod authors that raises a flag. */
export const POD_COMMENT_SHARE = 0.3;
/** Share of low-effort comments (emoji, stock phrases, spam, repeats) that raises a flag. */
export const LOW_EFFORT_SHARE = 0.6;
/** Share of comments in another language than the audience's that raises a flag. */
export const OTHER_LANGUAGE_SHARE = 0.6;
/**
 * The share of substantive comments that earns the full points for substance. Half for content
 * that invites talk (reviews, tutorials, everyday life), a quarter for content people simply
 * enjoy (comedy, music): nobody owes a funny clip a paragraph.
 */
export const SUBSTANCE_TARGET = 0.5;
export const SUBSTANCE_TARGET_LIGHT = 0.25;
/** A kind of post whose bar for comments is at least this high counts as content that invites talk. */
export const TALK_KIND_BAR = 1.5;

/**
 * With two or more serious findings the score cannot be higher than this, whatever the reach.
 * Wide reach is exactly what bought engagement is meant to suggest, so it must not outweigh it.
 */
export const SERIOUS_FINDINGS_CAP = 40;

/** The parts of the score and what each is worth. They add up to 100. */
export const QUALITY_WEIGHTS = { reach: 25, consistency: 15, conversation: 30, authenticity: 20, sponsored: 10 } as const;

/* ------------------------------------------------------------------ input */

export interface CommentInput {
  id: string;
  authorHandle: string;
  /** Null when the commenter's profile could not be read. */
  authorFollowers: number | null;
  text: string;
  postedAt: string | Date;
}

export interface PostInput {
  id: string;
  postedAt: string | Date;
  kind: PostKind;
  views: number;
  /** Null when the creator hides like counts. */
  likes: number | null;
  commentsCount: number;
  /** Null when the platform does not show shares. */
  shares: number | null;
  isSponsored: boolean;
  /** A sample of the comments, not all of them. */
  comments: CommentInput[];
}

export interface InsightSubject {
  platform: Platform;
  followers: number;
  audienceCountry: Market;
}

/* ------------------------------------------------------------------ output */

export type CommentCategory = 'substantive' | 'short' | 'emoji' | 'generic' | 'spam' | 'repeat';
export const COMMENT_CATEGORIES: CommentCategory[] = ['substantive', 'short', 'emoji', 'generic', 'spam', 'repeat'];

export interface QualityLine {
  part: keyof typeof QUALITY_WEIGHTS;
  points: number;
  max: number;
  /** One sentence that says why the line has these points. */
  note: string;
}

export type FlagCode =
  | 'likes_exceed_views'
  | 'likes_without_talk'
  | 'low_effort_comments'
  | 'repeated_comments'
  | 'empty_accounts'
  | 'comment_bursts'
  | 'engagement_pod'
  | 'other_language';

export interface InsightFlag {
  code: FlagCode;
  severity: 'high' | 'medium';
  title: string;
  /** What was counted, in a sentence. */
  evidence: string;
}

export interface AudienceInsights {
  /** True when there were enough recent posts to measure. Every figure below is null-ish otherwise. */
  enough: boolean;
  /** Posts inside the window that were read. */
  postCount: number;
  windowDays: number;
  minPosts: number;

  /** What a post usually gets: the recency-weighted median, rounded to three significant figures. */
  typicalViews: number;
  /** The middle half of recent posts. */
  viewRange: { low: number; high: number };
  consistency: { spread: number; label: 'steady' | 'variable' | 'erratic' };
  /** Posts far above the creator's own median. Upside, not expectation. */
  viral: { postId: string; views: number; multiple: number }[];
  /** Typical views as a share of followers, and the same for accounts of this size. */
  viewRate: number;
  tierViewRate: number;

  /** Interactions divided by views over the window, rounded to a tenth of a percent. */
  engagementRate: number;
  engagement: {
    /** Share of posts on which likes are hidden. */
    likesHiddenShare: number;
    /** True when hidden likes were filled in by an estimate. */
    likesEstimated: boolean;
    /** Signals that were not available, in words. */
    missing: string[];
  };

  comments: {
    sampled: number;
    counts: Record<CommentCategory, number>;
    substantiveShare: number;
    /** Distinct authors divided by comments. */
    authorDiversity: number;
    /** Comments per 1,000 views for each kind of post the creator makes, against the bar for it. */
    byKind: { kind: PostKind; posts: number; per1000: number; expected: number }[];
    examples: Partial<Record<CommentCategory, { text: string; author: string }[]>>;
  };

  /** Sponsored posts against the creator's own organic ones. Null when there are too few of either. */
  sponsored: { posts: number; viewsRatio: number; engagementRatio: number; label: 'holds' | 'dips' | 'drops' } | null;

  /** The sum of the lines, unless `scoreCap` holds it lower. */
  score: number;
  /** Set when serious findings limit the score. Null otherwise. */
  scoreCap: number | null;
  lines: QualityLine[];
  confidence: { level: 'high' | 'medium' | 'low'; reasons: string[] };
  flags: InsightFlag[];
  /** For a brand: what the figures mean, in sentences. */
  summary: string[];
  /** For the creator: what is pulling the score down and what would help. */
  advice: string[];
  /** One point per post, oldest first, for a chart. */
  series: { postId: string; postedAt: string; views: number; kind: PostKind; isSponsored: boolean; viral: boolean }[];
}

/* ------------------------------------------------------------------ comments */

const LANGUAGE_OF: Record<Market, 'de' | 'en' | 'fr'> = { DE: 'de', FR: 'fr', UK: 'en', US: 'en' };

/** Very common words. Enough to tell German, English and French apart in a short sentence. */
const STOPWORDS: Record<'de' | 'en' | 'fr', Set<string>> = {
  de: new Set('der die das und ich nicht ist du es ein eine mit auch auf für so wie was hab habe aber bei mir dir den dem im noch schon mal sehr gut wo wann warum danke bitte ja nein nur wenn dann oder mein dein kann wird sind war hat von zu'.split(' ')),
  en: new Set('the and is it you that this for with was are have not but what your just like can how where when why thanks please yes its my of to in on so do did does be been would love need really too'.split(' ')),
  fr: new Set('le la les et je ne pas est tu il elle un une avec aussi sur pour comme que qui mais chez moi toi des du au ce cette très bien où quand pourquoi merci oui non si ou mon ton peut sont était trop encore de en'.split(' ')),
};

/** Phrases that could sit under any post about anything. Compared after lower-casing and stripping punctuation. */
const STOCK_PHRASES = new Set(
  [
    'nice', 'nice one', 'nice post', 'nice pic', 'nice video', 'great', 'great post', 'great video', 'great content', 'good', 'so good',
    'love it', 'love this', 'i love it', 'love', 'amazing', 'awesome', 'wow', 'cool', 'beautiful', 'so beautiful', 'so pretty', 'pretty',
    'perfect', 'first', 'fire', 'goals', 'slay', 'queen', 'gorgeous', 'stunning', 'yes', 'omg', 'lol', 'obsessed', 'iconic', 'vibes',
    'schön', 'so schön', 'toll', 'mega', 'super', 'top', 'liebe es', 'wunderschön', 'hammer', 'stark', 'geil', 'krass', 'sehr schön',
    'erste', 'erster', 'wow toll', 'einfach toll', 'trop beau', 'trop belle', "j'adore", 'jadore', 'magnifique', 'génial', 'superbe',
    'canon', 'parfait', 'top top', 'bravo', 'sublime', 'incroyable', 'premier',
  ].map(normalise),
);

/** Self-promotion, giveaways and tag chains. A match is spam whatever else the comment says. */
const SPAM_PATTERNS: RegExp[] = [
  /https?:\/\/|www\./i,
  /\b(follow|check|visit|see)\s+(me|my|out my)\b/i,
  /\b(dm|message)\s+(me|us)\b/i,
  /\blink\s+in\s+(my\s+)?bio\b/i,
  /\b(giveaway|free\s+followers|promo\s+code|crypto|earn\s+\$?\d+|make\s+money)\b/i,
  /\b(folgt?\s+mir|schau(t)?\s+(mal\s+)?(bei\s+mir|auf\s+mein)|gewinnspiel|gratis\s+follower)\b/i,
  /\b(abonne[-\s]toi|va\s+voir\s+mon|concours|abonnés\s+gratuits)\b/i,
];

export interface ClassifiedComment {
  id: string;
  category: CommentCategory;
  /** The language the comment looks written in, when it could be told. */
  language: 'de' | 'en' | 'fr' | null;
}

/** Lower case, no emoji, no punctuation, single spaces. What two comments are compared by. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}‍️]/gu, ' ')
    .replace(/[^\p{L}\p{N}@'\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Sorts one comment, without looking at its neighbours.
 *
 *   emoji        nothing but emoji and punctuation
 *   spam         self-promotion, a giveaway, a link, or a chain of tagged friends
 *   generic      a stock phrase that would fit under any post
 *   short        one to three words that are not a stock phrase ("haha same", "wo gekauft?")
 *   substantive  four words or more: someone took the time to say something
 *
 * Repeats are found afterwards, across the whole sample (see `classifyComments`).
 */
export function classifyComment(text: string): Exclude<CommentCategory, 'repeat'> {
  const clean = normalise(text);
  const words = clean.split(' ').filter((word) => word && !word.startsWith('@') && /\p{L}/u.test(word));
  const mentions = clean.split(' ').filter((word) => word.startsWith('@') && word.length > 1).length;

  if (SPAM_PATTERNS.some((pattern) => pattern.test(text))) return 'spam';
  // Three friends tagged and next to nothing said is how giveaway chains look.
  if (mentions >= 3 && words.length <= 3) return 'spam';
  if (words.length === 0) return mentions > 0 ? 'short' : 'emoji';

  const phrase = words.join(' ');
  // "nice nice nice" is still "nice".
  const collapsed = [...new Set(words)].join(' ');
  if (STOCK_PHRASES.has(phrase) || STOCK_PHRASES.has(collapsed)) return 'generic';
  return words.length >= 4 ? 'substantive' : 'short';
}

export function detectLanguage(text: string): 'de' | 'en' | 'fr' | null {
  const words = normalise(text).split(' ');
  let best: 'de' | 'en' | 'fr' | null = null;
  let bestHits = 1; // One common word is not enough to call it.
  for (const language of ['de', 'en', 'fr'] as const) {
    const hits = words.filter((word) => STOPWORDS[language].has(word)).length;
    if (hits > bestHits) {
      best = language;
      bestHits = hits;
    }
  }
  return best;
}

/**
 * Sorts a creator's whole comment sample. A text of three words or more seen `REPEAT_COUNT` times
 * or more becomes a repeat. Shorter ones do not: "haha" and "part two" come from many real people.
 */
export function classifyComments(comments: CommentInput[]): ClassifiedComment[] {
  const seen = new Map<string, number>();
  for (const comment of comments) {
    const key = normalise(comment.text);
    // Emoji-only comments have no text left to repeat; they are counted as emoji.
    if (key) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return comments.map((comment) => {
    const own = classifyComment(comment.text);
    const key = normalise(comment.text);
    const repeated = (seen.get(key) ?? 0) >= REPEAT_COUNT && key.split(' ').length >= 3;
    // A stock phrase that repeats is still best described as a stock phrase; spam stays spam.
    const category: CommentCategory = repeated && (own === 'substantive' || own === 'short') ? 'repeat' : own;
    return { id: comment.id, category, language: own === 'substantive' ? detectLanguage(comment.text) : null };
  });
}

/* ------------------------------------------------------------------ the measurement */

export function computeInsights(subject: InsightSubject, allPosts: PostInput[], asOf: Date | number = Date.now()): AudienceInsights {
  const now = typeof asOf === 'number' ? asOf : asOf.getTime();
  const day = 86_400_000;
  const posts = allPosts
    .map((post) => ({ ...post, at: new Date(post.postedAt).getTime() }))
    .filter((post) => post.at <= now && now - post.at <= INSIGHT_WINDOW_DAYS * day)
    .sort((a, b) => b.at - a.at)
    .slice(0, INSIGHT_MAX_POSTS);

  const tierViewRate = TIER_VIEW_RATE[subject.platform][followerTier(subject.followers).id];

  if (posts.length < INSIGHT_MIN_POSTS) {
    const need = INSIGHT_MIN_POSTS - posts.length;
    return {
      ...EMPTY,
      postCount: posts.length,
      tierViewRate,
      confidence: {
        level: 'low',
        reasons: [`Only ${posts.length} post${posts.length === 1 ? '' : 's'} in the last ${INSIGHT_WINDOW_DAYS} days; ${INSIGHT_MIN_POSTS} are needed to measure.`],
      },
      summary: ['There are too few recent posts to measure. The figures on this profile are the creator’s own.'],
      advice: [`Add ${need} more post${need === 1 ? '' : 's'} from the last ${INSIGHT_WINDOW_DAYS} days and your figures are measured instead of self-reported.`],
      series: seriesOf(posts, Number.POSITIVE_INFINITY),
    };
  }

  /* Views. The centre is a median, so one viral post cannot set the price, and it is weighted by
     recency, so the account as it is now counts for more than the account three months ago. */
  const weighted = posts.map((post) => ({ value: post.views, weight: 0.5 ** ((now - post.at) / day / RECENCY_HALF_LIFE_DAYS) }));
  const median = quantile(weighted, 0.5);
  const low = quantile(weighted, 0.25);
  const high = quantile(weighted, 0.75);
  const typicalViews = roundSignificant(median, 3);
  const viralLine = median * VIRAL_MULTIPLE;
  const viral = posts
    .filter((post) => median > 0 && post.views > viralLine)
    .map((post) => ({ postId: post.id, views: post.views, multiple: Math.round((post.views / median) * 10) / 10 }))
    .sort((a, b) => b.views - a.views);
  const spread = median > 0 ? Math.round(((high - low) / median) * 100) / 100 : 0;
  const consistencyLabel = spread <= 0.6 ? 'steady' : spread <= 1.2 ? 'variable' : 'erratic';
  const viewRate = subject.followers > 0 ? typicalViews / subject.followers : 0;

  /* Engagement. Interactions over views across the window, so a post that was seen more counts
     for more. A viral post is capped at the viral line on both sides of the fraction: what
     strangers did on the one clip that travelled says little about the audience a brand reaches. */
  const visible = posts.filter((post) => post.likes !== null);
  const hiddenShare = 1 - visible.length / posts.length;
  const ownLikesPerInteraction = (() => {
    const others = visible.reduce((sum, post) => sum + post.commentsCount + (post.shares ?? 0), 0);
    const likes = visible.reduce((sum, post) => sum + (post.likes ?? 0), 0);
    return visible.length >= 3 && others > 0 ? likes / others : null;
  })();
  const likesPerInteraction = ownLikesPerInteraction ?? FALLBACK_LIKES_PER_INTERACTION;
  let interactions = 0;
  let views = 0;
  for (const post of posts) {
    const share = median > 0 && post.views > viralLine ? viralLine / post.views : 1;
    const others = post.commentsCount + (post.shares ?? 0);
    const likes = post.likes ?? others * likesPerInteraction;
    interactions += (likes + others) * share;
    views += post.views * share;
  }
  const engagementRate = views > 0 ? Math.round((interactions / views) * 1000) / 1000 : 0;
  const sharesMissing = posts.every((post) => post.shares === null);
  const missing: string[] = [];
  if (hiddenShare === 1) missing.push('Like counts are hidden on every post, so likes are estimated from comments and shares at a typical ratio.');
  else if (hiddenShare > 0) missing.push(`Like counts are hidden on ${percent(hiddenShare)} of posts; those are estimated from the creator’s own visible posts.`);
  if (sharesMissing) missing.push('Shares are not shown for this account and are left out.');

  /* Comments. */
  const sample = posts.flatMap((post) => post.comments.map((comment) => ({ ...comment, postId: post.id })));
  const classified = classifyComments(sample);
  const categoryOf = new Map(classified.map((entry) => [entry.id, entry]));
  const counts: Record<CommentCategory, number> = { substantive: 0, short: 0, emoji: 0, generic: 0, spam: 0, repeat: 0 };
  for (const entry of classified) counts[entry.category] += 1;
  const sampled = sample.length;
  const substantiveShare = sampled ? counts.substantive / sampled : 0;
  const lowEffortShare = sampled ? (counts.emoji + counts.generic + counts.spam + counts.repeat) / sampled : 0;
  const authors = new Set(sample.map((comment) => comment.authorHandle.toLowerCase()));
  const authorDiversity = sampled ? authors.size / sampled : 0;

  const examples: AudienceInsights['comments']['examples'] = {};
  for (const category of COMMENT_CATEGORIES) {
    const picked: { text: string; author: string }[] = [];
    const texts = new Set<string>();
    for (const comment of sample) {
      if (picked.length === 3) break;
      if (categoryOf.get(comment.id)?.category !== category || texts.has(comment.text)) continue;
      texts.add(comment.text);
      picked.push({ text: comment.text, author: comment.authorHandle });
    }
    if (picked.length) examples[category] = picked;
  }

  const byKind = POST_KINDS.flatMap((kind) => {
    const ofKind = posts.filter((post) => post.kind === kind);
    const kindViews = ofKind.reduce((sum, post) => sum + Math.min(post.views, viralLine || post.views), 0);
    if (ofKind.length === 0 || kindViews === 0) return [];
    // The cap again: comments under a viral clip are scaled like its views.
    const kindComments = ofKind.reduce((sum, post) => sum + post.commentsCount * (post.views > viralLine && viralLine > 0 ? viralLine / post.views : 1), 0);
    return [{ kind, posts: ofKind.length, per1000: Math.round((kindComments / kindViews) * 10_000) / 10, expected: EXPECTED_COMMENTS_PER_1000[kind] }];
  });
  // How well the talk under the posts meets the bar for each kind, weighted by how much of each the creator makes.
  const talkAdequacy = byKind.length
    ? byKind.reduce((sum, entry) => sum + Math.min(1, entry.per1000 / entry.expected) * entry.posts, 0) / byKind.reduce((sum, entry) => sum + entry.posts, 0)
    : 0;

  /* Flags. Each one names what was counted. */
  const flags: InsightFlag[] = [];

  const overLiked = visible.filter((post) => post.views > 0 && (post.likes ?? 0) / post.views > IMPLAUSIBLE_LIKE_RATE);
  if (visible.length > 0 && overLiked.length / visible.length >= 0.2) {
    flags.push({
      code: 'likes_exceed_views',
      severity: 'high',
      title: 'More likes than the views can explain',
      evidence: `${overLiked.length} of ${visible.length} posts have likes above ${percent(IMPLAUSIBLE_LIKE_RATE)} of their views. Likes at that rate do not come from people who watched.`,
    });
  }

  const totalLikes = visible.reduce((sum, post) => sum + (post.likes ?? 0), 0);
  const visibleComments = visible.reduce((sum, post) => sum + post.commentsCount, 0);
  const talkKinds = posts.filter((post) => EXPECTED_COMMENTS_PER_1000[post.kind] >= TALK_KIND_BAR).length / posts.length;
  const substanceTarget = talkKinds * SUBSTANCE_TARGET + (1 - talkKinds) * SUBSTANCE_TARGET_LIGHT;
  // Only where talk is expected: under comedy and music, likes without comments are normal.
  if (visible.length >= 5 && talkKinds >= 0.5 && totalLikes > 0 && totalLikes / Math.max(1, visibleComments) > PASSIVE_LIKES_PER_COMMENT) {
    flags.push({
      code: 'likes_without_talk',
      severity: 'medium',
      title: 'Many likes, almost no comments',
      evidence: `About ${Math.round(totalLikes / Math.max(1, visibleComments))} likes for every comment, on content that usually draws questions and opinions. Above ${PASSIVE_LIKES_PER_COMMENT} to 1 the audience is passive or the likes are not organic.`,
    });
  }

  if (sampled >= 20 && lowEffortShare > LOW_EFFORT_SHARE) {
    flags.push({
      code: 'low_effort_comments',
      severity: 'high',
      title: 'Most comments say nothing',
      evidence: `${percent(lowEffortShare)} of ${sampled} sampled comments are emoji only, stock phrases, self-promotion or repeats.`,
    });
  }

  if (sampled >= 20 && counts.repeat / sampled >= 0.1) {
    flags.push({
      code: 'repeated_comments',
      severity: 'high',
      title: 'The same comments again and again',
      evidence: `${counts.repeat} of ${sampled} sampled comments repeat a text that appears ${REPEAT_COUNT} times or more.`,
    });
  }

  const known = sample.filter((comment) => comment.authorFollowers !== null);
  const empty = known.filter((comment) => (comment.authorFollowers ?? 0) < EMPTY_ACCOUNT_FOLLOWERS);
  if (known.length >= 10 && empty.length / known.length > EMPTY_ACCOUNT_SHARE) {
    flags.push({
      code: 'empty_accounts',
      severity: 'high',
      title: 'Many comments from empty accounts',
      evidence: `${empty.length} of ${known.length} commenters whose profile could be read have fewer than ${EMPTY_ACCOUNT_FOLLOWERS} followers.`,
    });
  }

  const burstPosts = posts.filter((post) => {
    if (post.comments.length < 8) return false;
    const times = post.comments.map((comment) => new Date(comment.postedAt).getTime()).sort((a, b) => a - b);
    let best = 0;
    for (let start = 0, end = 0; end < times.length; end += 1) {
      while ((times[end] as number) - (times[start] as number) > BURST_MINUTES * 60_000) start += 1;
      best = Math.max(best, end - start + 1);
    }
    return best / times.length >= BURST_SHARE;
  });
  if (burstPosts.length >= 2) {
    flags.push({
      code: 'comment_bursts',
      severity: 'medium',
      title: 'Comments arrive in bursts',
      evidence: `On ${burstPosts.length} posts, ${percent(BURST_SHARE)} or more of the sampled comments were written within ${BURST_MINUTES} minutes of each other.`,
    });
  }

  const commented = posts.filter((post) => post.comments.length > 0);
  if (commented.length >= 5) {
    const postsByAuthor = new Map<string, Set<string>>();
    for (const comment of sample) {
      const key = comment.authorHandle.toLowerCase();
      postsByAuthor.set(key, (postsByAuthor.get(key) ?? new Set()).add(comment.postId));
    }
    const regulars = [...postsByAuthor].filter(([, on]) => on.size / commented.length >= POD_POST_SHARE).map(([author]) => author);
    const fromRegulars = sample.filter((comment) => regulars.includes(comment.authorHandle.toLowerCase())).length;
    if (regulars.length >= POD_MIN_AUTHORS && fromRegulars / sampled > POD_COMMENT_SHARE) {
      flags.push({
        code: 'engagement_pod',
        severity: 'medium',
        title: 'The same accounts under every post',
        evidence: `${regulars.length} accounts comment on ${percent(POD_POST_SHARE)} or more of the posts and wrote ${percent(fromRegulars / sampled)} of the sampled comments. Real people, perhaps, but a group that comments on each other, not an audience.`,
      });
    }
  }

  const audienceLanguage = LANGUAGE_OF[subject.audienceCountry];
  const told = classified.filter((entry) => entry.language !== null);
  // English turns up under every creator's posts, so it never counts against a German or French audience.
  const foreign = told.filter((entry) => entry.language !== audienceLanguage && entry.language !== 'en');
  if (told.length >= 15 && foreign.length / told.length > OTHER_LANGUAGE_SHARE) {
    flags.push({
      code: 'other_language',
      severity: 'medium',
      title: 'Comments are in another language than the audience',
      evidence: `${foreign.length} of ${told.length} longer comments are in a language that does not fit an audience in ${subject.audienceCountry}.`,
    });
  }

  /* Sponsored posts against the creator's own organic ones. */
  const sponsoredPosts = posts.filter((post) => post.isSponsored);
  const organicPosts = posts.filter((post) => !post.isSponsored);
  let sponsored: AudienceInsights['sponsored'] = null;
  if (sponsoredPosts.length >= 2 && organicPosts.length >= 4) {
    const rate = (list: typeof posts): number => {
      const v = list.reduce((sum, post) => sum + post.views, 0);
      const i = list.reduce((sum, post) => sum + (post.likes ?? (post.commentsCount + (post.shares ?? 0)) * likesPerInteraction) + post.commentsCount + (post.shares ?? 0), 0);
      return v > 0 ? i / v : 0;
    };
    const organicMedian = plainMedian(organicPosts.map((post) => post.views));
    const viewsRatio = organicMedian > 0 ? Math.round((plainMedian(sponsoredPosts.map((post) => post.views)) / organicMedian) * 100) / 100 : 0;
    const organicRate = rate(organicPosts);
    const engagementRatio = organicRate > 0 ? Math.round((rate(sponsoredPosts) / organicRate) * 100) / 100 : 0;
    sponsored = { posts: sponsoredPosts.length, viewsRatio, engagementRatio, label: viewsRatio >= 0.8 ? 'holds' : viewsRatio >= 0.5 ? 'dips' : 'drops' };
  }

  /* The score. Five lines, each with the sentence that explains it. */
  const W = QUALITY_WEIGHTS;
  const lines: QualityLine[] = [];

  const reachShare = tierViewRate > 0 ? Math.min(1, viewRate / tierViewRate) : 0;
  lines.push({
    part: 'reach',
    points: Math.round(W.reach * reachShare),
    max: W.reach,
    note: `A typical post reaches ${percent(viewRate)} of the follower count; accounts of this size usually reach about ${percent(tierViewRate)}.`,
  });

  // Full points up to a spread of 0.5, none from 1.5: the middle half of posts is then wider than the median itself.
  const consistencyShare = clamp(1 - (spread - 0.5), 0, 1);
  lines.push({
    part: 'consistency',
    points: Math.round(W.consistency * consistencyShare),
    max: W.consistency,
    note:
      consistencyLabel === 'steady'
        ? 'Views are steady from post to post, so the typical figure is a fair forecast.'
        : consistencyLabel === 'variable'
          ? 'Views vary from post to post. Expect anything inside the range.'
          : 'Views swing widely. One post says little about the next.',
  });

  // Two thirds for what is said, one third for how much is said against the bar for the kind of content.
  const substanceShare = sampled ? Math.min(1, substantiveShare / substanceTarget) : 0.5;
  const conversationShare = sampled ? (substanceShare * 2 + talkAdequacy) / 3 : 0.5;
  lines.push({
    part: 'conversation',
    points: Math.round(W.conversation * conversationShare),
    max: W.conversation,
    note: sampled
      ? `${percent(substantiveShare)} of ${sampled} sampled comments say something of substance, and the amount of talk is ${talkAdequacy >= 0.95 ? 'what this kind of content usually draws' : talkAdequacy >= 0.6 ? 'a little under what this kind of content usually draws' : 'well under what this kind of content usually draws'}.`
      : 'No comments were sampled, so this line stands at the middle.',
  });

  const penalty = flags.reduce((sum, flag) => sum + (flag.severity === 'high' ? 10 : 5), 0);
  lines.push({
    part: 'authenticity',
    points: Math.max(0, W.authenticity - penalty),
    max: W.authenticity,
    note: flags.length === 0 ? 'None of the checks for inflated engagement found anything.' : `${flags.length} check${flags.length === 1 ? '' : 's'} found something. See below.`,
  });

  // Between a ratio of 0.3 (nothing) and 0.8 (everything). Unknown stands a little above the middle.
  const sponsoredShare = sponsored ? clamp((sponsored.viewsRatio - 0.3) / 0.5, 0, 1) : 0.6;
  lines.push({
    part: 'sponsored',
    points: Math.round(W.sponsored * sponsoredShare),
    max: W.sponsored,
    note: sponsored
      ? `Sponsored posts get ${percent(sponsored.viewsRatio)} of the views of the creator’s other posts.`
      : 'Too few sponsored posts to compare with the others.',
  });

  const serious = flags.filter((flag) => flag.severity === 'high').length;
  const scoreCap = serious >= 2 ? SERIOUS_FINDINGS_CAP : null;
  const score = Math.min(lines.reduce((sum, line) => sum + line.points, 0), scoreCap ?? 100);

  /* Confidence: how much there was to measure from. */
  const reasons: string[] = [];
  if (posts.length < 15) reasons.push(`Based on ${posts.length} posts; 15 or more give a steadier picture.`);
  if (hiddenShare > 0.5) reasons.push('Like counts are hidden on most posts, so engagement leans on comments and shares.');
  if (sampled < 30) reasons.push(sampled === 0 ? 'No comments were sampled.' : `Only ${sampled} comments were sampled.`);
  const level = reasons.length === 0 ? 'high' : reasons.length === 1 ? 'medium' : 'low';
  if (reasons.length === 0) reasons.push(`${posts.length} posts and ${sampled} sampled comments from the last ${INSIGHT_WINDOW_DAYS} days.`);

  /* Words. */
  const summary: string[] = [
    `A typical post gets about ${compact(typicalViews)} views; half of recent posts landed between ${compact(low)} and ${compact(high)}.`,
  ];
  if (viral.length) {
    summary.push(
      `${viral.length === 1 ? 'One post' : `${viral.length} posts`} went far beyond that (up to ${viral[0]?.multiple}× the usual). That is upside, not what to plan with, and it is left out of the price.`,
    );
  }
  if (sampled) {
    const talkative = byKind.filter((entry) => entry.expected >= TALK_KIND_BAR && entry.posts >= 2);
    const light = talkKinds <= 0.4;
    if (substantiveShare >= substanceTarget && !light) summary.push('Followers write real comments: questions, opinions, their own experience. That is an audience that pays attention.');
    else if (light && lowEffortShare <= LOW_EFFORT_SHARE) summary.push('Few long comments, which is normal for this kind of content: people watch, laugh or listen and move on.');
    else if (talkative.length && substantiveShare < 0.25)
      summary.push(
        `Few comments say anything of substance (${percent(substantiveShare)}): most are emoji, stock phrases, repeats or short reactions. More questions and opinions would be expected here.`,
      );
    else summary.push('Comments are a mix of short reactions and some with substance.');
  }
  if (sponsored) {
    summary.push(
      sponsored.label === 'holds'
        ? 'Sponsored posts do about as well as the others, so the audience stays when a brand is involved.'
        : sponsored.label === 'dips'
          ? `Sponsored posts get ${percent(sponsored.viewsRatio)} of the usual views. Plan with the lower figure.`
          : `Sponsored posts get ${percent(sponsored.viewsRatio)} of the usual views. The audience turns away from paid content.`,
    );
  }
  summary.push(flags.length === 0 ? 'No sign of bought or traded engagement.' : `${flags.length} sign${flags.length === 1 ? '' : 's'} of inflated engagement, listed with what was counted.`);

  const advice: string[] = [];
  const line = (part: QualityLine['part']): QualityLine => lines.find((entry) => entry.part === part) as QualityLine;
  if (line('reach').points < W.reach * 0.7) advice.push('Your posts reach a smaller share of your followers than accounts of your size usually do. Followers who no longer watch count against you here.');
  if (line('consistency').points < W.consistency * 0.6) advice.push('Your views swing a lot between posts. A steadier format makes your rate easier for a brand to trust.');
  if (sampled && substantiveShare < substanceTarget) advice.push('Posts that ask a question or show something people can try draw the comments that count most here.');
  if (flags.length) advice.push('The checks below found patterns that look like inflated engagement. If a giveaway or a comment group caused them, they fade as newer posts replace those in the window.');
  if (sponsored && sponsored.label !== 'holds') advice.push('Your sponsored posts are watched less than your others. Brands look at this first.');
  if (hiddenShare > 0) advice.push('You hide like counts on some posts. That is fine, but it lowers the confidence of the measurement.');
  if (advice.length === 0) advice.push('Nothing is pulling your score down. Keep posting the way you do.');

  return {
    enough: true,
    postCount: posts.length,
    windowDays: INSIGHT_WINDOW_DAYS,
    minPosts: INSIGHT_MIN_POSTS,
    typicalViews,
    viewRange: { low: Math.round(low), high: Math.round(high) },
    consistency: { spread, label: consistencyLabel },
    viral,
    viewRate: Math.round(viewRate * 1000) / 1000,
    tierViewRate,
    engagementRate,
    engagement: { likesHiddenShare: Math.round(hiddenShare * 100) / 100, likesEstimated: hiddenShare > 0, missing },
    comments: {
      sampled,
      counts,
      substantiveShare: Math.round(substantiveShare * 100) / 100,
      authorDiversity: Math.round(authorDiversity * 100) / 100,
      byKind,
      examples,
    },
    sponsored,
    score,
    scoreCap,
    lines,
    confidence: { level, reasons },
    flags,
    summary,
    advice,
    series: seriesOf(posts, viralLine),
  };
}

const EMPTY: AudienceInsights = {
  enough: false,
  postCount: 0,
  windowDays: INSIGHT_WINDOW_DAYS,
  minPosts: INSIGHT_MIN_POSTS,
  typicalViews: 0,
  viewRange: { low: 0, high: 0 },
  consistency: { spread: 0, label: 'steady' },
  viral: [],
  viewRate: 0,
  tierViewRate: 0,
  engagementRate: 0,
  engagement: { likesHiddenShare: 0, likesEstimated: false, missing: [] },
  comments: { sampled: 0, counts: { substantive: 0, short: 0, emoji: 0, generic: 0, spam: 0, repeat: 0 }, substantiveShare: 0, authorDiversity: 0, byKind: [], examples: {} },
  sponsored: null,
  score: 0,
  scoreCap: null,
  lines: [],
  confidence: { level: 'low', reasons: [] },
  flags: [],
  summary: [],
  advice: [],
  series: [],
};

function seriesOf(posts: (PostInput & { at: number })[], viralLine: number): AudienceInsights['series'] {
  return [...posts]
    .sort((a, b) => a.at - b.at)
    .map((post) => ({
      postId: post.id,
      postedAt: new Date(post.at).toISOString(),
      views: post.views,
      kind: post.kind,
      isSponsored: post.isSponsored,
      viral: viralLine > 0 && post.views > viralLine,
    }));
}

/** The value below which `q` of the total weight lies. */
function quantile(items: { value: number; weight: number }[], q: number): number {
  const sorted = [...items].sort((a, b) => a.value - b.value);
  const total = sorted.reduce((sum, item) => sum + item.weight, 0);
  let running = 0;
  for (const item of sorted) {
    running += item.weight;
    if (running >= q * total) return item.value;
  }
  return sorted[sorted.length - 1]?.value ?? 0;
}

function plainMedian(values: number[]): number {
  return quantile(values.map((value) => ({ value, weight: 1 })), 0.5);
}

/** 52,340 to three significant figures is 52,300. Measured figures are not more exact than that. */
export function roundSignificant(value: number, digits: number): number {
  if (value <= 0) return 0;
  const magnitude = 10 ** (Math.floor(Math.log10(value)) + 1 - digits);
  return Math.round(Math.round(value / magnitude) * magnitude);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function percent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

function compact(value: number): string {
  if (value >= 1_000_000) return `${Math.round(value / 100_000) / 10}M`;
  if (value >= 10_000) return `${Math.round(value / 1000)}K`;
  if (value >= 1000) return `${Math.round(value / 100) / 10}K`;
  return String(Math.round(value));
}
