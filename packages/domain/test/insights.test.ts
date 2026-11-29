import { describe, expect, it } from 'vitest';
import {
  classifyComment,
  classifyComments,
  computeInsights,
  creatorValue,
  detectLanguage,
  INSIGHT_MIN_POSTS,
  QUALITY_WEIGHTS,
  roundSignificant,
  SERIOUS_FINDINGS_CAP,
  type CommentInput,
  type CreatorProfile,
  type InsightSubject,
  type PostInput,
} from '../src';

const NOW = Date.UTC(2026, 10, 28, 12);
const DAY = 86_400_000;
const subject: InsightSubject = { platform: 'tiktok', followers: 100_000, audienceCountry: 'DE' };

const REAL = [
  'Hab das seit zwei Wochen und meine Haut ist deutlich ruhiger.',
  'Wo hast du das gekauft, ich finde es nirgends?',
  'Bei mir hat das leider gepillt, sobald Sonnencreme drüber war.',
  'Machst du nach einem Monat noch ein Update dazu?',
  'Ich finde gut, dass du auch die Nachteile nennst.',
  'Geht das auch bei sehr trockener Haut im Winter?',
];

let commentId = 0;
function comment(text: string, overrides: Partial<CommentInput> = {}): CommentInput {
  commentId += 1;
  return { id: `c${commentId}`, authorHandle: `user${commentId}`, authorFollowers: 240, text, postedAt: new Date(NOW - DAY + commentId * 3_600_000), ...overrides };
}

function post(index: number, overrides: Partial<PostInput> = {}): PostInput {
  const views = overrides.views ?? 40_000;
  return {
    id: `p${index}`,
    postedAt: new Date(NOW - (index + 1) * 4 * DAY),
    kind: 'review',
    views,
    likes: Math.round(views * 0.06),
    commentsCount: Math.round(views * 0.004),
    shares: Math.round(views * 0.006),
    isSponsored: false,
    comments: [comment(REAL[index % REAL.length] as string), comment(REAL[(index + 1) % REAL.length] + ' Danke!'), comment('haha genau'), comment('😍😍')],
    ...overrides,
  };
}

/** Twelve ordinary posts with slightly different views. */
function healthy(): PostInput[] {
  return [...Array(12).keys()].map((index) => post(index, { views: 36_000 + index * 800 }));
}

describe('sorting comments', () => {
  it('tells substance from noise', () => {
    expect(classifyComment('Hab das seit zwei Wochen und bin begeistert')).toBe('substantive');
    expect(classifyComment('wo gekauft?')).toBe('short');
    expect(classifyComment('😍😍😍')).toBe('emoji');
    expect(classifyComment('Nice!!')).toBe('generic');
    expect(classifyComment('so schön 😍')).toBe('generic');
    expect(classifyComment('nice nice nice')).toBe('generic');
    expect(classifyComment('Follow me for daily pics')).toBe('spam');
    expect(classifyComment('Promo code in my bio 🎁')).toBe('spam');
    expect(classifyComment('@lena @tom @mia schaut')).toBe('spam');
    expect(classifyComment('@lena das musst du sehen, genau dein Humor')).toBe('substantive');
  });

  it('marks a longer text as a repeat from its third appearance, and leaves short ones alone', () => {
    const sample = [
      ...[1, 2, 3].map(() => comment('Great content keep it up bro')),
      ...[1, 2, 3, 4].map(() => comment('haha same')),
      comment('This one is said only once by someone'),
    ];
    const categories = classifyComments(sample).map((entry) => entry.category);
    expect(categories.filter((category) => category === 'repeat')).toHaveLength(3);
    expect(categories.filter((category) => category === 'short')).toHaveLength(4);
    expect(categories.at(-1)).toBe('substantive');
  });

  it('recognises the language of a sentence', () => {
    expect(detectLanguage('Ich habe das auch und es ist sehr gut')).toBe('de');
    expect(detectLanguage('I have this too and it is really good')).toBe('en');
    expect(detectLanguage('Je ne sais pas si c’est pour moi')).toBe('fr');
    expect(detectLanguage('ok')).toBeNull();
  });
});

describe('measuring views', () => {
  it('does not measure from too few posts', () => {
    const insights = computeInsights(subject, healthy().slice(0, INSIGHT_MIN_POSTS - 1), NOW);
    expect(insights.enough).toBe(false);
    expect(insights.postCount).toBe(INSIGHT_MIN_POSTS - 1);
    expect(insights.confidence.level).toBe('low');
  });

  it('ignores posts outside the window and in the future', () => {
    const posts = [...healthy(), post(40, { postedAt: new Date(NOW - 120 * DAY), views: 9_000_000 }), post(41, { postedAt: new Date(NOW + DAY), views: 9_000_000 })];
    expect(computeInsights(subject, posts, NOW).postCount).toBe(12);
  });

  it('takes the middle, so one viral post does not move what is typical', () => {
    const calm = computeInsights(subject, healthy(), NOW);
    const posts = healthy();
    posts[3] = post(3, { views: 2_000_000, kind: 'comedy' });
    const withViral = computeInsights(subject, posts, NOW);

    const mean = posts.reduce((sum, p) => sum + p.views, 0) / posts.length;
    expect(mean).toBeGreaterThan(190_000);
    expect(Math.abs(withViral.typicalViews - calm.typicalViews)).toBeLessThanOrEqual(2_000);
    expect(withViral.viral).toHaveLength(1);
    expect(withViral.viral[0]).toMatchObject({ postId: 'p3', views: 2_000_000 });
    expect(withViral.viral[0]?.multiple).toBeGreaterThan(40);
    expect(withViral.summary.join(' ')).toMatch(/upside/);
    // The engagement of the outlier is capped along with its views.
    expect(Math.abs(withViral.engagementRate - calm.engagementRate)).toBeLessThan(0.01);
  });

  it('weights recent posts more', () => {
    // The newest six posts get 80,000 views, the older six 20,000.
    const posts = [...Array(12).keys()].map((index) => post(index, { views: index < 6 ? 80_000 : 20_000 }));
    expect(computeInsights(subject, posts, NOW).typicalViews).toBe(80_000);
  });

  it('gives a range and says how steady the account is', () => {
    const steady = computeInsights(subject, healthy(), NOW);
    expect(steady.viewRange.low).toBeLessThanOrEqual(steady.typicalViews);
    expect(steady.viewRange.high).toBeGreaterThanOrEqual(steady.typicalViews);
    expect(steady.consistency.label).toBe('steady');

    const wild = computeInsights(subject, [...Array(12).keys()].map((index) => post(index, { views: [4_000, 90_000, 15_000, 240_000][index % 4] as number })), NOW);
    expect(wild.consistency.label).toBe('erratic');
    expect(wild.lines.find((line) => line.part === 'consistency')?.points).toBeLessThan(5);
  });

  it('rounds measured figures to what they are good for', () => {
    expect(roundSignificant(52_340, 3)).toBe(52_300);
    expect(roundSignificant(1_304_999, 3)).toBe(1_300_000);
    expect(roundSignificant(905, 3)).toBe(905);
    expect(roundSignificant(0, 3)).toBe(0);
  });
});

describe('measuring engagement', () => {
  it('is interactions over views', () => {
    // 6% likes, 0.4% comments, 0.6% shares.
    expect(computeInsights(subject, healthy(), NOW).engagementRate).toBe(0.07);
  });

  it('estimates hidden likes from the creator’s own visible posts and lowers nothing else', () => {
    const posts = healthy().map((p, index) => (index % 2 === 0 ? { ...p, likes: null } : p));
    const insights = computeInsights(subject, posts, NOW);
    expect(insights.engagementRate).toBe(0.07);
    expect(insights.engagement.likesEstimated).toBe(true);
    expect(insights.engagement.likesHiddenShare).toBe(0.5);
    expect(insights.engagement.missing.join(' ')).toMatch(/hidden on 50% of posts/);
    expect(insights.confidence.level).toBe(computeInsights(subject, healthy(), NOW).confidence.level);
  });

  it('still measures when every like count is hidden, with lower confidence', () => {
    const insights = computeInsights(subject, healthy().map((p) => ({ ...p, likes: null })), NOW);
    expect(insights.enough).toBe(true);
    // 1% comments and shares, times one plus the fallback of 40 likes each.
    expect(insights.engagementRate).toBeCloseTo(0.41, 2);
    expect(insights.engagement.missing.join(' ')).toMatch(/hidden on every post/);
    expect(insights.confidence.level).not.toBe('high');
    expect(insights.advice.join(' ')).toMatch(/hide like counts/);
  });

  it('says so when shares are not available', () => {
    const insights = computeInsights({ ...subject, platform: 'instagram' }, healthy().map((p) => ({ ...p, shares: null })), NOW);
    expect(insights.engagement.missing.join(' ')).toMatch(/Shares are not shown/);
    expect(insights.engagementRate).toBe(0.064);
  });
});

describe('the audience quality score', () => {
  it('adds up to 100 and explains every line', () => {
    expect(Object.values(QUALITY_WEIGHTS).reduce((sum, value) => sum + value, 0)).toBe(100);
    const insights = computeInsights(subject, healthy(), NOW);
    expect(insights.lines.map((line) => line.part)).toEqual(['reach', 'consistency', 'conversation', 'authenticity', 'sponsored']);
    expect(insights.lines.every((line) => line.points >= 0 && line.points <= line.max && line.note.length > 10)).toBe(true);
    expect(insights.score).toBe(insights.lines.reduce((sum, line) => sum + line.points, 0));
    expect(insights.flags).toEqual([]);
    expect(insights.scoreCap).toBeNull();
    expect(insights.score).toBeGreaterThan(75);
  });

  it('does not punish comedy for having few and short comments', () => {
    const funny = [...Array(12).keys()].map((index) =>
      post(index, {
        kind: 'comedy',
        commentsCount: 30, // 0.75 per 1,000 views: thin for a review, fine for a joke.
        comments: [comment(REAL[index % REAL.length] as string), comment('haha genau'), comment('zu gut 😂'), comment('😂😂😂')],
      }),
    );
    const asComedy = computeInsights(subject, funny, NOW);
    const asReview = computeInsights(subject, funny.map((p) => ({ ...p, kind: 'review' as const })), NOW);
    const conversation = (insights: typeof asComedy) => insights.lines.find((line) => line.part === 'conversation')?.points ?? 0;

    expect(conversation(asComedy)).toBe(QUALITY_WEIGHTS.conversation);
    expect(conversation(asReview)).toBeLessThan(QUALITY_WEIGHTS.conversation * 0.6);
    expect(asComedy.flags).toEqual([]);
    expect(asComedy.summary.join(' ')).toMatch(/normal for this kind of content/);
  });

  it('rewards a reviewer whose followers write real comments', () => {
    const insights = computeInsights(subject, healthy(), NOW);
    expect(insights.comments.substantiveShare).toBe(0.5);
    expect(insights.summary.join(' ')).toMatch(/real comments/);
    expect(insights.comments.examples.substantive?.length).toBe(3);
    expect(insights.comments.byKind).toEqual([{ kind: 'review', posts: 12, per1000: 4, expected: 3 }]);
  });

  it('flags a comment section that was bought', () => {
    const bought = [...Array(12).keys()].map((index) => {
      const at = NOW - (index + 1) * 4 * DAY;
      const burst = (text: string, i: number): CommentInput => comment(text, { authorFollowers: i % 4 === 0 ? 300 : 2, postedAt: new Date(at + 3_600_000 + i * 20_000) });
      return post(index, {
        postedAt: new Date(at),
        comments: ['🔥🔥🔥', 'Nice!', 'Great content keep it up bro', 'Wow this is so amazing dear', 'Follow me for daily pics', '😍', 'Amazing', 'Great content keep it up bro', 'Love it', '👏👏'].map(burst),
      });
    });
    const insights = computeInsights(subject, bought, NOW);
    const codes = insights.flags.map((flag) => flag.code);
    expect(codes).toEqual(expect.arrayContaining(['low_effort_comments', 'repeated_comments', 'empty_accounts', 'comment_bursts']));
    expect(insights.flags.every((flag) => /\d/.test(flag.evidence))).toBe(true);
    expect(insights.lines.find((line) => line.part === 'authenticity')?.points).toBe(0);
    expect(insights.scoreCap).toBe(SERIOUS_FINDINGS_CAP);
    expect(insights.score).toBeLessThanOrEqual(SERIOUS_FINDINGS_CAP);
    expect(insights.summary.at(-1)).toMatch(/signs of inflated engagement/);
  });

  it('flags likes that the views cannot explain', () => {
    const posts = healthy().map((p, index) => (index < 4 ? { ...p, likes: Math.round(p.views * 0.5) } : p));
    expect(computeInsights(subject, posts, NOW).flags.map((flag) => flag.code)).toContain('likes_exceed_views');
  });

  it('flags many likes with nobody talking, but only where talk is expected', () => {
    const silent = healthy().map((p) => ({ ...p, commentsCount: 6 }));
    expect(computeInsights(subject, silent, NOW).flags.map((flag) => flag.code)).toContain('likes_without_talk');
    const music = silent.map((p) => ({ ...p, kind: 'music' as const }));
    expect(computeInsights(subject, music, NOW).flags.map((flag) => flag.code)).not.toContain('likes_without_talk');
  });

  it('flags a group of accounts that comments under every post', () => {
    const pod = healthy().map((p) => ({
      ...p,
      comments: [comment('Mega!', { authorHandle: 'anna.k' }), comment('haha genau', { authorHandle: 'tobi_92' }), comment('Top 👌', { authorHandle: 'lea.fit' }), comment(REAL[0] as string)],
    }));
    const flag = computeInsights(subject, pod, NOW).flags.find((entry) => entry.code === 'engagement_pod');
    expect(flag?.evidence).toMatch(/^3 accounts/);
  });

  it('flags comments in a language that does not fit the audience, and never English', () => {
    const french = healthy().map((p) => ({ ...p, comments: [comment('Je ne sais pas si c’est pour moi mais je veux essayer'), comment('Ma sœur est dans le même cas que toi')] }));
    expect(computeInsights(subject, french, NOW).flags.map((flag) => flag.code)).toContain('other_language');
    const english = healthy().map((p) => ({ ...p, comments: [comment('I have this too and it is really good for my skin'), comment('Where did you get this from, I need it')] }));
    expect(computeInsights(subject, english, NOW).flags.map((flag) => flag.code)).not.toContain('other_language');
  });

  it('compares sponsored posts with the creator’s own', () => {
    expect(computeInsights(subject, healthy(), NOW).sponsored).toBeNull();
    const posts = healthy().map((p, index) => (index % 4 === 0 ? { ...p, isSponsored: true, views: Math.round(p.views * 0.6), likes: Math.round(p.views * 0.03) } : p));
    const insights = computeInsights(subject, posts, NOW);
    expect(insights.sponsored).toMatchObject({ posts: 3, label: 'dips' });
    expect(insights.sponsored?.viewsRatio).toBeGreaterThan(0.5);
    expect(insights.sponsored?.viewsRatio).toBeLessThan(0.7);
    expect(insights.lines.find((line) => line.part === 'sponsored')?.points).toBeLessThan(QUALITY_WEIGHTS.sponsored);
  });

  it('lowers confidence when there is little to go on', () => {
    expect(computeInsights(subject, healthy(), NOW).confidence.level).toBe('medium'); // 12 posts
    const many = [...Array(18).keys()].map((index) => post(index, { postedAt: new Date(NOW - (index + 1) * 3 * DAY) }));
    expect(computeInsights(subject, many, NOW).confidence.level).toBe('high');
    expect(computeInsights(subject, many.map((p) => ({ ...p, comments: [] })), NOW).confidence.level).toBe('medium');
  });

  it('is the same every time', () => {
    const posts = healthy();
    expect(computeInsights(subject, posts, NOW)).toEqual(computeInsights(subject, posts, NOW));
  });
});

describe('pricing and where the figures come from', () => {
  const creator: CreatorProfile = { platform: 'tiktok', genres: ['beauty'], followers: 128_000, engagementRate: 0.089, avgViews: 52_000, audienceCountry: 'DE', audienceShare: 0.78 };

  it('gives measured engagement its bonus', () => {
    expect(creatorValue(creator).qualityFactor).toBe(1.1);
    expect(creatorValue({ ...creator, figuresSource: 'measured' }).qualityFactor).toBe(1.1);
  });

  it('caps the factor at 1.0 while the figures are the creator’s own word', () => {
    expect(creatorValue({ ...creator, figuresSource: 'self_reported' }).qualityFactor).toBe(1);
  });

  it('still lowers the factor for self-reported engagement below the median', () => {
    expect(creatorValue({ ...creator, engagementRate: 0.05, figuresSource: 'self_reported' }).qualityFactor).toBe(0.84);
  });
});
