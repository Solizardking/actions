-- SPDX-License-Identifier: MIT
-- Validation branch only; no production reward slots.
BEGIN;
CREATE SCHEMA IF NOT EXISTS clawd_reward_review;
CREATE TABLE IF NOT EXISTS clawd_reward_review.synthetic_reservations (
  payment_id text PRIMARY KEY CHECK (payment_id ~ '^smoke:[a-z0-9-]{1,80}$'),
  intent_digest text NOT NULL CHECK (intent_digest ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON SCHEMA clawd_reward_review FROM PUBLIC;
REVOKE ALL ON TABLE clawd_reward_review.synthetic_reservations FROM PUBLIC;
COMMIT;
