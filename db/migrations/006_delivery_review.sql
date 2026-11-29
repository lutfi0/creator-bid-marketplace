-- Delivering a video becomes a small process: the creator uploads the raw cut, the brand approves
-- it or asks once for a revision, and only an approved video is posted and its link sent.
-- The payout is held until then and released with the link.

ALTER TABLE bids
  -- NULL on an accepted offer means nothing has been uploaded yet.
  ADD COLUMN delivery_stage text
    CHECK (delivery_stage IN ('in_review', 'revision_requested', 'approved', 'completed')),
  -- The number of the latest uploaded version: 0, 1 or 2.
  ADD COLUMN delivery_version integer NOT NULL DEFAULT 0 CHECK (delivery_version BETWEEN 0 AND 2),
  -- A brand may ask for one revision. This is set when it does, and never cleared.
  ADD COLUMN revision_used boolean NOT NULL DEFAULT false,
  ADD COLUMN last_upload_at timestamptz,
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN payout_released_at timestamptz,
  -- When the delivery last moved, for sorting what needs attention.
  ADD COLUMN delivery_updated_at timestamptz,
  ADD CONSTRAINT bids_review_only_for_accepted CHECK (delivery_stage IS NULL OR status = 'won'),
  -- A link is only stored for a delivery that is complete, and a complete delivery has one.
  ADD CONSTRAINT bids_link_means_completed CHECK ((delivered_at IS NOT NULL) = (delivery_stage IS NOT DISTINCT FROM 'completed')),
  ADD CONSTRAINT bids_payout_with_completion CHECK ((payout_released_at IS NOT NULL) = (delivery_stage IS NOT DISTINCT FROM 'completed'));

-- The auto-approval job looks for videos that have waited too long for a review.
CREATE INDEX bids_in_review_idx ON bids (last_upload_at) WHERE delivery_stage = 'in_review';

-- One row per uploaded version. The file itself is on disk under UPLOAD_DIR, by `stored_name`.
CREATE TABLE delivery_files (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bid_id         uuid NOT NULL REFERENCES bids (id) ON DELETE CASCADE,
  version        integer NOT NULL CHECK (version BETWEEN 1 AND 2),
  -- Random, never taken from the upload, so a file name cannot escape the directory.
  stored_name    text NOT NULL CHECK (stored_name ~ '^[A-Za-z0-9._-]+$'),
  original_name  text NOT NULL,
  content_type   text NOT NULL CHECK (content_type IN ('video/mp4', 'video/quicktime', 'video/webm')),
  size_bytes     bigint NOT NULL CHECK (size_bytes > 0),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bid_id, version)
);

-- What happened on a delivery, in order. Both sides read the same log.
CREATE TABLE delivery_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bid_id      uuid NOT NULL REFERENCES bids (id) ON DELETE CASCADE,
  actor       text NOT NULL CHECK (actor IN ('creator', 'brand', 'system')),
  kind        text NOT NULL CHECK (kind IN ('uploaded', 'downloaded', 'revision_requested', 'revised', 'approved',
                                            'auto_approved', 'link_submitted', 'payout_released', 'note')),
  note        text CHECK (note IS NULL OR length(note) BETWEEN 1 AND 500),
  version     integer,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX delivery_events_bid_idx ON delivery_events (bid_id, created_at, id);

-- Releasing a payout is a third kind of money movement, one per accepted offer. Reservations and
-- settlements stay one per campaign. The CHECK is rebuilt from what is there, so kinds added by
-- another migration are kept.
ALTER TABLE ledger_outbox ADD COLUMN bid_id uuid REFERENCES bids (id);

DO $$
DECLARE
  definition text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definition
    FROM pg_constraint WHERE conrelid = 'ledger_outbox'::regclass AND conname = 'ledger_outbox_kind_check';
  IF definition IS NOT NULL AND definition NOT LIKE '%payout%' THEN
    ALTER TABLE ledger_outbox DROP CONSTRAINT ledger_outbox_kind_check;
    EXECUTE 'ALTER TABLE ledger_outbox ADD CONSTRAINT ledger_outbox_kind_check '
         || replace(definition, 'ARRAY[', 'ARRAY[''payout''::text, ');
  END IF;
END $$;

ALTER TABLE ledger_outbox DROP CONSTRAINT ledger_outbox_campaign_id_kind_key;
CREATE UNIQUE INDEX ledger_outbox_campaign_kind_key ON ledger_outbox (campaign_id, kind) WHERE bid_id IS NULL;
CREATE UNIQUE INDEX ledger_outbox_payout_key ON ledger_outbox (bid_id) WHERE kind = 'payout';
ALTER TABLE ledger_outbox ADD CONSTRAINT ledger_outbox_payout_has_bid CHECK ((kind = 'payout') = (bid_id IS NOT NULL));
