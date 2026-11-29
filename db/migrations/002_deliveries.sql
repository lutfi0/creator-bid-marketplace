-- A creator who won submits the link to the video they posted.
-- In this demo a submitted link is approved at once; a real review step would sit between.

ALTER TABLE bids
  ADD COLUMN delivery_url text,
  ADD COLUMN delivered_at timestamptz,
  ADD CONSTRAINT bids_delivery_only_for_winners CHECK (delivered_at IS NULL OR status = 'won'),
  ADD CONSTRAINT bids_delivery_complete CHECK ((delivery_url IS NULL) = (delivered_at IS NULL));
