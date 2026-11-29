-- Direct offers, the watchlist with its reports, and the assistant's request history.

-- A campaign made from a direct offer is private: it is never listed and only its two parties
-- can read it. Everything else about it (the accepted bid, the ledger entries, the delivery) is an
-- ordinary closed campaign, so the pages and jobs that handle accepted offers need no second path.
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private'));

-- An offer a brand makes to one creator. The creator may accept, decline, or counter once.
CREATE TABLE direct_offers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_id   uuid NOT NULL REFERENCES advertisers (id),
  creator_id      uuid NOT NULL REFERENCES creators (id),
  title           text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 120),
  brief           text NOT NULL CHECK (length(trim(brief)) BETWEEN 10 AND 2000),
  type            text NOT NULL DEFAULT 'product' CHECK (type IN ('product', 'music', 'app')),
  -- Copied from the creator when the offer is made: one video on their platform, for their audience.
  platform        text NOT NULL CHECK (platform IN ('tiktok', 'instagram')),
  market          text NOT NULL,
  currency        text NOT NULL CHECK (currency IN ('EUR', 'USD')),
  -- What the creator would receive. The platform fee is added on top for the brand.
  fee_minor       bigint NOT NULL CHECK (fee_minor > 0),
  fee_bps         integer NOT NULL CHECK (fee_bps BETWEEN 0 AND 5000),
  -- The creator's one counter. A second one is refused by this constraint as well as by the code.
  counter_minor   bigint CHECK (counter_minor IS NULL OR counter_minor > 0),
  counter_note    text CHECK (counter_note IS NULL OR length(counter_note) <= 500),
  countered_at    timestamptz,
  status          text NOT NULL DEFAULT 'sent'
                    CHECK (status IN ('sent', 'countered', 'accepted', 'declined', 'expired', 'withdrawn')),
  declined_by     text CHECK (declined_by IN ('creator', 'brand')),
  decline_reason  text CHECK (decline_reason IS NULL OR length(decline_reason) <= 500),
  -- The amount both sides agreed on, and the private campaign that carries the deal from there.
  agreed_minor    bigint,
  campaign_id     uuid REFERENCES campaigns (id),
  answer_by       timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  decided_at      timestamptz,
  CHECK ((status = 'countered') <= (counter_minor IS NOT NULL)),
  CHECK ((status = 'accepted') = (campaign_id IS NOT NULL)),
  CHECK ((status = 'accepted') = (agreed_minor IS NOT NULL)),
  CHECK ((status IN ('sent', 'countered')) = (decided_at IS NULL))
);

CREATE INDEX direct_offers_advertiser_idx ON direct_offers (advertiser_id, created_at DESC);
CREATE INDEX direct_offers_creator_idx ON direct_offers (creator_id, created_at DESC);
-- The scheduled job looks for offers whose answer-by date has passed.
CREATE INDEX direct_offers_due_idx ON direct_offers (answer_by) WHERE status IN ('sent', 'countered');

-- Creators a brand follows.
CREATE TABLE watchlist (
  advertiser_id  uuid NOT NULL REFERENCES advertisers (id),
  creator_id     uuid NOT NULL REFERENCES creators (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (advertiser_id, creator_id)
);

-- A creator's figures on one day. Growth and "rising" are read from this history.
CREATE TABLE creator_snapshots (
  creator_id       uuid NOT NULL REFERENCES creators (id),
  taken_on         date NOT NULL,
  followers        integer NOT NULL CHECK (followers >= 0),
  avg_views        integer NOT NULL CHECK (avg_views >= 0),
  engagement_rate  numeric(6, 4) NOT NULL CHECK (engagement_rate >= 0 AND engagement_rate <= 1),
  PRIMARY KEY (creator_id, taken_on)
);

-- A report written for one brand: what moved on its watchlist and who is rising near it.
-- The content is stored as it was on the day, so an old report still says what it said then.
CREATE TABLE brand_reports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_id  uuid NOT NULL REFERENCES advertisers (id),
  trigger        text NOT NULL CHECK (trigger IN ('scheduled', 'manual')),
  period_start   date NOT NULL,
  period_end     date NOT NULL,
  content        jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX brand_reports_advertiser_idx ON brand_reports (advertiser_id, created_at DESC);

-- One row per request to the assistant: what was asked, what it looked at, what it answered.
-- It is the history the brand can reopen and the count the monthly allowance is checked against.
CREATE TABLE assistant_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_id  uuid NOT NULL REFERENCES advertisers (id),
  prompt         text NOT NULL CHECK (length(trim(prompt)) BETWEEN 1 AND 2000),
  engine         text NOT NULL CHECK (engine IN ('model', 'rules')),
  status         text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  answer         text NOT NULL DEFAULT '',
  -- What it looked at, in order, and the results to show: both are lists of small JSON objects.
  steps          jsonb NOT NULL DEFAULT '[]',
  blocks         jsonb NOT NULL DEFAULT '[]',
  created_at     timestamptz NOT NULL DEFAULT now(),
  finished_at    timestamptz
);

CREATE INDEX assistant_requests_advertiser_idx ON assistant_requests (advertiser_id, created_at DESC);
