-- 2026-12-29 online withdrawal function (art. 54-bis Codice del Consumo). New table only: `orders` is untouched.
-- Run ONCE per D1 database (toffler-merch-test = preview, toffler-merch = live), BEFORE deploying the code.
-- Rollback: none needed, an unused table is harmless. Never drop it while it holds customer requests.
CREATE TABLE IF NOT EXISTS withdrawals (
  seq            INTEGER PRIMARY KEY AUTOINCREMENT,
  id             TEXT NOT NULL UNIQUE,
  client_key     TEXT NOT NULL UNIQUE,
  created_at     INTEGER NOT NULL,
  name           TEXT NOT NULL,
  email          TEXT NOT NULL,
  paypal_ref     TEXT,
  designs        TEXT NOT NULL,
  lang           TEXT NOT NULL,
  ip_hash        TEXT,
  receipt_status TEXT NOT NULL DEFAULT 'new'
);
CREATE INDEX IF NOT EXISTS withdrawals_time ON withdrawals(created_at);
