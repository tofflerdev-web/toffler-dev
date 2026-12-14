-- toffler.dev tee run: one row per checkout attempt. D1 (SQLite).
-- status: reserved (holds pieces until expires_at) -> capturing -> paid
--         released (expired/failed/declined, frees the pieces) | refunded (frees the pieces)
-- Pieces taken = SUM(qty) of paid + capturing + reserved-not-expired. The cap is enforced in ONE INSERT.
CREATE TABLE IF NOT EXISTS orders (
  ref              TEXT PRIMARY KEY,
  paypal_order_id  TEXT UNIQUE,
  status           TEXT NOT NULL,
  qty              INTEGER NOT NULL,
  items            TEXT NOT NULL,
  country          TEXT NOT NULL,
  subtotal_cents   INTEGER NOT NULL,
  shipping_cents   INTEGER NOT NULL,
  total_cents      INTEGER NOT NULL,
  ip_hash          TEXT,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL,
  capture_id       TEXT,
  payer_name       TEXT,
  payer_email      TEXT,
  ship_json        TEXT,
  paid_at          INTEGER,
  promo_code       TEXT
);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status, expires_at);
