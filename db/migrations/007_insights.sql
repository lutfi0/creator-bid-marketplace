-- A creator's figures are measured from their recent posts instead of typed in.
--
-- In production the posts come from the platform, after the creator has authorised the app.
-- This demo has no platform connection, so the same rows are seeded and can be edited by hand.

ALTER TABLE creators
  -- 'measured' once there are enough recent posts; until then the creator's own figures stand
  -- and pricing does not reward them for engagement it cannot check.
  ADD COLUMN figures_source text NOT NULL DEFAULT 'self_reported' CHECK (figures_source IN ('self_reported', 'measured')),
  ADD COLUMN figures_measured_at timestamptz,
  ADD COLUMN figures_post_count integer NOT NULL DEFAULT 0 CHECK (figures_post_count >= 0),
  -- The audience quality score at the last measurement, kept here so a list of creators can show it.
  ADD COLUMN quality_score integer CHECK (quality_score BETWEEN 0 AND 100);

CREATE TABLE creator_posts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  posted_at         timestamptz NOT NULL,
  kind              text NOT NULL CHECK (kind IN ('review', 'tutorial', 'lifestyle', 'comedy', 'music', 'other')),
  caption           text NOT NULL DEFAULT '' CHECK (length(caption) <= 300),
  views             integer NOT NULL CHECK (views >= 0),
  -- NULL means the creator hides like counts. It is not zero.
  likes             integer CHECK (likes >= 0),
  comments_count    integer NOT NULL DEFAULT 0 CHECK (comments_count >= 0),
  -- NULL means the platform does not show shares for this post.
  shares            integer CHECK (shares >= 0),
  duration_seconds  integer NOT NULL DEFAULT 30 CHECK (duration_seconds BETWEEN 1 AND 3600),
  is_sponsored      boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX creator_posts_recent_idx ON creator_posts (creator_id, posted_at DESC);

-- A sample of the comments under a post, not all of them.
CREATE TABLE post_comments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id           uuid NOT NULL REFERENCES creator_posts (id) ON DELETE CASCADE,
  author_handle     text NOT NULL CHECK (length(author_handle) BETWEEN 1 AND 40),
  -- NULL when the commenter's profile could not be read.
  author_followers  integer CHECK (author_followers >= 0),
  text              text NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
  likes             integer NOT NULL DEFAULT 0 CHECK (likes >= 0),
  posted_at         timestamptz NOT NULL
);

CREATE INDEX post_comments_post_idx ON post_comments (post_id, posted_at);
