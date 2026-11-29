-- An issued invoice does not change. It is written down when the payment succeeds (or, for
-- payments made before this column existed, just before the billing details are next edited).
ALTER TABLE payments ADD COLUMN invoice jsonb;
