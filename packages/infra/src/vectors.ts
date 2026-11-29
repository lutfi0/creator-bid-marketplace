import { cosine, creatorConceptVector, vectorLiteral } from '@bidbrief/domain';
import type { Queryable } from './db';
import type { CreatorRow } from './rows';

/**
 * Keeping the concept vectors in step with the profiles, and comparing them in the database.
 * The rules themselves live in @bidbrief/domain; this is only the plumbing around them.
 */

export async function setConceptVector(
  db: Queryable,
  creator: Pick<CreatorRow, 'id' | 'genres' | 'bio' | 'display_name'>,
): Promise<void> {
  const vector = creatorConceptVector({ genres: creator.genres, bio: creator.bio, displayName: creator.display_name });
  await db.query('UPDATE creators SET concept_vector = $2::vector WHERE id = $1', [creator.id, vectorLiteral(vector)]);
}

/** Recomputes every creator's vector. Idempotent; run after migrations and seeding. */
export async function rebuildConceptVectors(db: Queryable): Promise<number> {
  const { rows } = await db.query<CreatorRow>('SELECT * FROM creators');
  for (const row of rows) await setConceptVector(db, row);
  return rows.length;
}

/**
 * Semantic similarity of one query vector against the given creators, computed by pgvector where
 * a stored vector exists. A creator whose vector has not been built yet is compared in memory, so
 * search never depends on the rebuild having run.
 */
export async function conceptSimilarities(
  db: Queryable,
  queryVector: readonly number[],
  creators: readonly CreatorRow[],
): Promise<Map<string, number>> {
  if (!queryVector.some((value) => value > 0)) return new Map(creators.map((creator): [string, number] => [creator.id, 0]));
  const { rows } = await db.query<{ id: string; sim: number | null }>(
    'SELECT id, 1 - (concept_vector <=> $1::vector) AS sim FROM creators',
    [vectorLiteral(queryVector)],
  );
  const stored = new Map(rows.map((row): [string, number | null] => [row.id, row.sim]));
  return new Map(
    creators.map((creator): [string, number] => {
      const sim = stored.get(creator.id);
      const value =
        sim ??
        cosine(
          queryVector,
          creatorConceptVector({ genres: creator.genres, bio: creator.bio, displayName: creator.display_name }),
        );
      return [creator.id, value];
    }),
  );
}
