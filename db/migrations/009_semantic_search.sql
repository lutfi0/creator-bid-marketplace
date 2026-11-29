-- Semantic search over the marketplace's own creators, and one person across platforms.
-- Requires the pgvector image (pgvector/pgvector:pg17 in docker-compose and the Helm chart).

CREATE EXTENSION IF NOT EXISTS vector;

-- One person may hold a profile on each platform. The identity ties those profiles together;
-- a creator without one is simply a person not linked yet.
CREATE TABLE creator_identities (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label       text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE creators ADD COLUMN IF NOT EXISTS identity_id uuid REFERENCES creator_identities (id);

-- A creator's place in the topic space (packages/domain/src/concepts.ts). The dimension is
-- CONCEPTS.length; keep the two in step. Compared with pgvector's cosine operator in search.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS concept_vector vector(11);

-- The same handle on two platforms is two profiles of possibly one person, not a collision.
ALTER TABLE creators DROP CONSTRAINT IF EXISTS creators_handle_key;
ALTER TABLE creators ADD CONSTRAINT creators_platform_handle_key UNIQUE (platform, handle);

CREATE INDEX IF NOT EXISTS creators_concept_vector_idx ON creators USING hnsw (concept_vector vector_cosine_ops);
