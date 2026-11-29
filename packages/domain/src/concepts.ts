import type { Genre } from './types';

/**
 * The marketplace's topic space: one concept per genre, with the words that stand for it and the
 * fields that sit next to it.
 *
 * Search uses this space twice. A creator's profile becomes a vector over the concepts (their
 * genres plus the words in their name and bio), and a request becomes one too (its words, spread
 * one step into neighbouring fields). The cosine between the two is the semantic fit: "japanese
 * chef knife" reaches a cooking creator whose bio never says "knife", and when no cooking creator
 * exists at all, the neighbouring fields (product reviewers, home & lifestyle) are the nearest
 * fits instead of an empty list.
 *
 * Everything here is a pure function, so the rules stay testable without a database. The vectors
 * are stored in Postgres (pgvector) and compared there; `CONCEPTS.length` is the dimension of the
 * `concept_vector` column in db/migrations/009_semantic_search.sql — keep the two in step.
 */

export interface Concept {
  id: Genre;
  /** Normalised words and phrases that stand for this field. */
  words: readonly string[];
  /** Neighbouring fields, and how much of an activation spills into them (0 to 1). */
  near: Partial<Record<Genre, number>>;
}

export const CONCEPTS: readonly Concept[] = [
  {
    id: 'beauty',
    words: ['beauty', 'skincare', 'skin care', 'makeup', 'make up', 'cosmetics', 'hair', 'serum', 'routine'],
    near: { fashion: 0.6, lifestyle: 0.4 },
  },
  {
    id: 'comedy',
    words: ['comedy', 'funny', 'humor', 'humour', 'sketch', 'sketches', 'prank', 'pranks'],
    near: { lifestyle: 0.3, music: 0.3 },
  },
  {
    id: 'fashion',
    words: ['fashion', 'style', 'streetwear', 'street style', 'outfit', 'outfits', 'clothing', 'sneakers'],
    near: { beauty: 0.5, lifestyle: 0.4 },
  },
  {
    id: 'finance',
    words: ['finance', 'money', 'investing', 'budgeting', 'fintech', 'savings', 'stocks'],
    near: { tech: 0.3 },
  },
  {
    id: 'fitness',
    words: ['fitness', 'workout', 'workouts', 'gym', 'running', 'sport', 'sports', 'training', 'yoga'],
    near: { lifestyle: 0.4, food: 0.3 },
  },
  {
    id: 'food',
    words: [
      'food', 'cooking', 'cook', 'chef', 'chefs', 'kitchen', 'recipe', 'recipes', 'baking', 'bake',
      'coffee', 'restaurant', 'culinary', 'knife', 'knives', 'blade', 'santoku', 'gyuto', 'cuisine',
      'foodie', 'meal', 'meals',
    ],
    // A kitchen tool is also a product: when no cook exists, reviewers are the nearest fit.
    near: { lifestyle: 0.5, tech: 0.35 },
  },
  {
    id: 'gaming',
    words: ['gaming', 'games', 'gamer', 'gamers', 'esports', 'streamer', 'gameplay'],
    near: { tech: 0.5 },
  },
  {
    id: 'lifestyle',
    words: ['lifestyle', 'daily life', 'vlog', 'vlogs', 'home', 'house', 'routine', 'daily'],
    near: { food: 0.3, travel: 0.3 },
  },
  {
    id: 'music',
    words: ['music', 'musician', 'musicians', 'singer', 'singers', 'songs', 'band', 'producer'],
    near: { comedy: 0.3 },
  },
  {
    id: 'tech',
    words: [
      'tech', 'technology', 'gadget', 'gadgets', 'software', 'apps', 'app', 'review', 'reviews',
      'reviewer', 'unboxing', 'hardware', 'smartphone', 'phone', 'camera', 'headphones', 'testing',
    ],
    near: { gaming: 0.6, finance: 0.3 },
  },
  {
    id: 'travel',
    words: ['travel', 'trips', 'outdoor', 'outdoors', 'hiking', 'city trips', 'adventure'],
    near: { lifestyle: 0.5 },
  },
];

export const CONCEPT_COUNT = CONCEPTS.length;

const INDEX = new Map(CONCEPTS.map((concept, i): [Genre, number] => [concept.id, i]));

/** Lower case, without accents or punctuation, the same way names and handles are matched. */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Whole-word or whole-phrase hits, so "app" does not match "happy". */
function hits(text: string, words: readonly string[]): number {
  return words.filter((word) => new RegExp(`(^| )${word}( |$)`).test(text)).length;
}

function unit(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm > 0 ? vector.map((value) => value / norm) : vector;
}

/**
 * A creator's place in the topic space: their main genre counts fully, secondary ones partly, and
 * the words in their name and bio add evidence on top.
 */
export function creatorConceptVector(profile: { genres: readonly Genre[]; bio?: string | null; displayName?: string }): number[] {
  const vector = new Array<number>(CONCEPT_COUNT).fill(0);
  profile.genres.forEach((genre, i) => {
    const index = INDEX.get(genre);
    if (index !== undefined) vector[index] = (vector[index] ?? 0) + (i === 0 ? 1 : 0.6);
  });
  const text = normalise(`${profile.displayName ?? ''} ${profile.bio ?? ''}`);
  if (text) {
    CONCEPTS.forEach((concept, i) => {
      vector[i] = (vector[i] ?? 0) + 0.4 * Math.min(hits(text, concept.words), 3);
    });
  }
  return unit(vector);
}

/**
 * A request's place in the topic space: the concepts its words activate, spread one step into
 * neighbouring fields so the nearest fit is never an empty list.
 */
export function queryConceptVector(query: string): number[] {
  const text = normalise(query);
  const direct = CONCEPTS.map((concept) => Math.min(hits(text, concept.words), 2));
  const spread = [...direct];
  CONCEPTS.forEach((concept, i) => {
    if (direct[i] === 0) return;
    for (const [neighbour, weight] of Object.entries(concept.near)) {
      const index = INDEX.get(neighbour as Genre);
      if (index !== undefined) spread[index] = (spread[index] ?? 0) + (direct[i] ?? 0) * (weight ?? 0);
    }
  });
  return unit(spread);
}

/** Cosine similarity, 0 to 1 for these non-negative vectors; 0 when either side is empty. */
export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
    na += (a[i] ?? 0) ** 2;
    nb += (b[i] ?? 0) ** 2;
  }
  return na > 0 && nb > 0 ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

/** The concepts a vector actually activates, strongest first. For explaining a result. */
export function topConcepts(vector: readonly number[], min = 0.15): { id: Genre; weight: number }[] {
  return CONCEPTS.map((concept, i) => ({ id: concept.id, weight: vector[i] ?? 0 }))
    .filter((entry) => entry.weight >= min)
    .sort((a, b) => b.weight - a.weight)
    .map((entry) => ({ id: entry.id, weight: Math.round(entry.weight * 100) / 100 }));
}

/**
 * The words a free-text search should try: the request's own words first, then the vocabulary of
 * the two concepts it activates most. "japanese chef knife" also tries "cooking", "kitchen",
 * "recipe" — the words a cook's bio actually contains.
 */
export function expandTerms(query: string, limit = 14): string[] {
  const text = normalise(query);
  const own = text.split(' ').filter((word) => word.length > 1);
  const direct = CONCEPTS.map((concept, i) => ({ i, n: Math.min(hits(text, concept.words), 2) }))
    .filter((entry) => entry.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 2);
  const added = direct.flatMap((entry) => CONCEPTS[entry.i]?.words ?? []);
  return [...new Set([...own, ...added])].slice(0, limit);
}

/** pgvector's text format, for passing a vector as a query parameter. */
export function vectorLiteral(vector: readonly number[]): string {
  return `[${vector.map((value) => Math.round(value * 1e6) / 1e6).join(',')}]`;
}
