-- Money is stored as integers in minor units (cents). Rates are stored as fractions.
-- Time comes from the database clock everywhere, so the server, the worker and the
-- deadline check can never disagree about "now".

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE advertisers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  country     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE creators (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handle            text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9._]{2,30}$'),
  display_name      text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 80),
  platform          text NOT NULL CHECK (platform IN ('tiktok', 'instagram')),
  genres            text[] NOT NULL CHECK (cardinality(genres) BETWEEN 1 AND 3),
  followers         integer NOT NULL CHECK (followers >= 0),
  engagement_rate   numeric(6, 4) NOT NULL CHECK (engagement_rate >= 0 AND engagement_rate <= 1),
  avg_views         integer NOT NULL CHECK (avg_views >= 0),
  audience_country  text NOT NULL,
  audience_share    numeric(4, 3) NOT NULL CHECK (audience_share > 0 AND audience_share <= 1),
  display_currency  text NOT NULL DEFAULT 'EUR' CHECK (display_currency IN ('EUR', 'USD')),
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campaigns (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_id         uuid NOT NULL REFERENCES advertisers (id),
  title                 text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 120),
  brief                 text NOT NULL CHECK (length(trim(brief)) BETWEEN 10 AND 2000),
  type                  text NOT NULL CHECK (type IN ('product', 'music', 'app')),
  platform              text NOT NULL CHECK (platform IN ('tiktok', 'instagram')),
  market                text NOT NULL,
  genres                text[] NOT NULL DEFAULT '{}',
  min_followers         integer NOT NULL DEFAULT 0 CHECK (min_followers >= 0),
  min_engagement_rate   numeric(6, 4) NOT NULL DEFAULT 0 CHECK (min_engagement_rate >= 0 AND min_engagement_rate <= 1),
  currency              text NOT NULL CHECK (currency IN ('EUR', 'USD')),
  budget_minor          bigint NOT NULL CHECK (budget_minor > 0),
  target_cpm_minor      integer NOT NULL CHECK (target_cpm_minor > 0),
  max_cpm_minor         integer NOT NULL,
  min_creators          integer NOT NULL CHECK (min_creators BETWEEN 1 AND 100),
  -- Copied from the platform setting when the campaign is created, so a later fee change
  -- cannot alter a campaign that is already running.
  fee_bps               integer NOT NULL CHECK (fee_bps BETWEEN 0 AND 5000),
  bidding_deadline      timestamptz NOT NULL,
  status                text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at             timestamptz,
  -- Totals written by the closing job, in the same transaction that decides the bids.
  spent_minor           bigint,
  payout_minor          bigint,
  fee_minor             bigint,
  refund_minor          bigint,
  winners               integer,
  expected_views        bigint,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (max_cpm_minor >= target_cpm_minor),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL)),
  -- The database itself refuses a close that spends more than the budget.
  CHECK (spent_minor IS NULL OR (spent_minor >= 0 AND spent_minor <= budget_minor)),
  CHECK (spent_minor IS NULL OR spent_minor + refund_minor = budget_minor)
);

-- The closing job looks for open campaigns whose deadline has passed.
CREATE INDEX campaigns_due_idx ON campaigns (bidding_deadline) WHERE status = 'open';
CREATE INDEX campaigns_advertiser_idx ON campaigns (advertiser_id, created_at DESC);

CREATE TABLE bids (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id      uuid NOT NULL REFERENCES campaigns (id),
  creator_id       uuid NOT NULL REFERENCES creators (id),
  amount_minor     bigint NOT NULL CHECK (amount_minor > 0),
  -- The creator's value when the bid was placed. Closing uses these, not the live profile.
  expected_views   integer NOT NULL CHECK (expected_views > 0),
  quality_factor   numeric(3, 2) NOT NULL CHECK (quality_factor > 0),
  match_score      integer NOT NULL,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'won', 'lost', 'withdrawn')),
  -- Set by the closing job.
  rank             integer,
  fee_minor        bigint,
  cost_minor       bigint,
  loss_reason      text,
  decided_at       timestamptz,
  placed_at        timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, creator_id),
  CHECK ((status IN ('won', 'lost')) = (decided_at IS NOT NULL))
);

CREATE INDEX bids_creator_idx ON bids (creator_id, placed_at DESC);

-- Money movements that still have to reach the ledger. A row is written in the same
-- transaction as the business change it belongs to, and sent afterwards. The row id is the
-- ledger's idempotency key, so sending it twice books it once.
CREATE TABLE ledger_outbox (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id   uuid NOT NULL REFERENCES campaigns (id),
  kind          text NOT NULL CHECK (kind IN ('reserve', 'settle')),
  payload       jsonb NOT NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'posted')),
  attempts      integer NOT NULL DEFAULT 0,
  last_error    text,
  ledger_tx_id  bigint,
  created_at    timestamptz NOT NULL DEFAULT now(),
  posted_at     timestamptz,
  UNIQUE (campaign_id, kind)
);

CREATE INDEX ledger_outbox_pending_idx ON ledger_outbox (created_at) WHERE status = 'pending';

-- One row per run of the scheduled job, so "did it run, and what did it do" has an answer.
CREATE TABLE job_runs (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job                text NOT NULL,
  started_at         timestamptz NOT NULL DEFAULT now(),
  finished_at        timestamptz,
  campaigns_closed   integer NOT NULL DEFAULT 0,
  ledger_posted      integer NOT NULL DEFAULT 0,
  error              text
);

CREATE INDEX job_runs_recent_idx ON job_runs (job, started_at DESC);
