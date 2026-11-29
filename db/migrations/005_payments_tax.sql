-- Paying for a campaign, and the tax that goes with it.
--
-- A campaign now starts as 'unpaid'. Creators cannot see it and nothing is reserved in the ledger
-- until the payment provider reports the money as received. Then it becomes 'open'.

ALTER TABLE campaigns DROP CONSTRAINT campaigns_status_check;
ALTER TABLE campaigns ADD CONSTRAINT campaigns_status_check CHECK (status IN ('unpaid', 'open', 'closed'));

-- For a campaign published with "creators can make offers for N days": the N, in seconds.
-- Bidding time starts when the campaign is paid, so the deadline is set again at that moment.
ALTER TABLE campaigns ADD COLUMN bidding_seconds integer CHECK (bidding_seconds IS NULL OR bidding_seconds > 0);

-- Who is billed. The VAT id is checked for its format only, not against a tax office.
ALTER TABLE advertisers
  ADD COLUMN billing_country text,
  ADD COLUMN vat_id text CHECK (vat_id IS NULL OR length(vat_id) BETWEEN 4 AND 20),
  ADD COLUMN company_name text CHECK (company_name IS NULL OR length(company_name) <= 120);

-- Where a creator is taxed, and whether they charge VAT on their invoices at all.
ALTER TABLE creators
  ADD COLUMN tax_country text,
  ADD COLUMN vat_registered boolean NOT NULL DEFAULT false;

-- One payment per campaign. It can be tried again after a decline; it is the same payment.
CREATE TABLE payments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id      uuid NOT NULL UNIQUE REFERENCES campaigns (id) ON DELETE CASCADE,
  advertiser_id    uuid NOT NULL REFERENCES advertisers (id) ON DELETE CASCADE,
  -- 'paysim' is the simulated provider. 'seed' marks demo history that never went through one.
  -- 'none' is a deployment with payments switched off.
  provider         text NOT NULL,
  -- The provider's id of the payment. Null until the amount is final (see tax evidence).
  provider_ref     text UNIQUE,
  client_secret    text,
  status           text NOT NULL DEFAULT 'requires_payment'
                   CHECK (status IN ('requires_payment', 'requires_action', 'succeeded', 'failed')),
  currency         text NOT NULL CHECK (currency IN ('EUR', 'USD')),
  -- The campaign budget: what is charged before tax. The platform fee is inside it.
  net_minor        bigint NOT NULL CHECK (net_minor > 0),
  -- VAT is added on top of the budget. It is never taken out of it.
  vat_minor        bigint NOT NULL DEFAULT 0 CHECK (vat_minor >= 0),
  total_minor      bigint NOT NULL,
  vat_rate_bps     integer NOT NULL DEFAULT 0 CHECK (vat_rate_bps BETWEEN 0 AND 3000),
  tax_treatment    text NOT NULL,
  tax_country      text NOT NULL,
  -- The signals the tax country was decided from, and the brand's confirmation if one was needed.
  tax_evidence     jsonb NOT NULL DEFAULT '{}',
  card_brand       text,
  card_last4       text,
  failure_code     text,
  failure_message  text,
  -- True when the payment was completed with the demo "skip payment" button.
  demo_skipped     boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  paid_at          timestamptz,
  CHECK (total_minor = net_minor + vat_minor),
  CHECK ((status = 'succeeded') = (paid_at IS NOT NULL))
);

CREATE INDEX payments_advertiser_idx ON payments (advertiser_id, created_at DESC);

-- Budget that was not spent goes back to the brand when the campaign closes, with its share of VAT.
CREATE TABLE payment_refunds (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id    uuid NOT NULL UNIQUE REFERENCES payments (id) ON DELETE CASCADE,
  net_minor     bigint NOT NULL CHECK (net_minor > 0),
  vat_minor     bigint NOT NULL DEFAULT 0 CHECK (vat_minor >= 0),
  provider_ref  text,
  status        text NOT NULL CHECK (status IN ('succeeded', 'failed')),
  note          text,
  attempts      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Webhooks already handled, by the provider's event id. A second delivery of one is ignored.
CREATE TABLE payment_events (
  event_id     text PRIMARY KEY,
  type         text NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now()
);
