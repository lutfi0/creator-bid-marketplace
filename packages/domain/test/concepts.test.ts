import { describe, expect, it } from 'vitest';
import { CONCEPT_COUNT, CONCEPTS, cosine, creatorConceptVector, expandTerms, queryConceptVector, topConcepts, vectorLiteral } from '../src';

const cook = creatorConceptVector({ genres: ['food'], displayName: 'Anna', bio: 'Recipes from my kitchen.' });
const reviewer = creatorConceptVector({ genres: ['tech'], displayName: 'Gus', bio: 'Honest gadget reviews.' });
const musician = creatorConceptVector({ genres: ['music'], displayName: 'Mia', bio: 'Songs and sessions.' });

describe('concept space', () => {
  it('has one concept per genre and unit vectors', () => {
    expect(CONCEPT_COUNT).toBe(CONCEPTS.length);
    for (const vector of [cook, reviewer, musician]) {
      expect(vector).toHaveLength(CONCEPT_COUNT);
      const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
      expect(norm).toBeCloseTo(1, 6);
    }
  });

  it('reads a knife brief as the cooking field', () => {
    const query = queryConceptVector('japanese chef knife');
    expect(topConcepts(query)[0]?.id).toBe('food');
  });

  it('reaches a cook whose bio never says knife', () => {
    const query = queryConceptVector('japanese chef knife');
    expect(cosine(query, cook)).toBeGreaterThan(0.5);
  });

  it('spreads into neighbouring fields so the nearest fit is a reviewer, not a musician', () => {
    const query = queryConceptVector('japanese chef knife');
    expect(cosine(query, reviewer)).toBeGreaterThan(0.2);
    expect(cosine(query, reviewer)).toBeGreaterThan(cosine(query, musician));
    expect(cosine(query, musician)).toBe(0);
  });

  it('expands the query with the vocabulary of the field it activates', () => {
    const terms = expandTerms('japanese chef knife');
    expect(terms).toContain('japanese');
    expect(terms).toContain('cooking');
    expect(terms).toContain('kitchen');
  });

  it('is safe on empty input', () => {
    expect(cosine(queryConceptVector(''), cook)).toBe(0);
    expect(topConcepts(queryConceptVector(''))).toEqual([]);
    expect(expandTerms('')).toEqual([]);
    expect(vectorLiteral(new Array(CONCEPT_COUNT).fill(0))).toBe(`[${new Array(CONCEPT_COUNT).fill(0).join(',')}]`);
  });
});
