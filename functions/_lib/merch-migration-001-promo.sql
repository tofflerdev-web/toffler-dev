-- 2026-12-14 BIGFATTY: record the optional promo code on the order. Nullable, so every existing row and the old
-- code keep working. Run ONCE per D1 database (toffler-merch = live, toffler-merch-test = preview), BEFORE deploying the code.
-- Rollback (optional - the column is harmless to leave): ALTER TABLE orders DROP COLUMN promo_code;
ALTER TABLE orders ADD COLUMN promo_code TEXT;
