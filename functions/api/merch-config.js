// GET /api/merch-config - what the /merch/ page needs: is the shop open, the PayPal client id (public by design),
// and how many pieces are left. Counts only; no order data.
import { CAP, PRICE_CENTS, SIZES, WORLD, configured, stock, json } from "../_lib/merch.js";

export async function onRequestGet({ env }) {
  const open = configured(env);
  let s = { cap: CAP, sold: 0, remaining: CAP };
  if (env.MERCH_DB) { try { s = await stock(env.MERCH_DB); } catch { /* db not ready: report closed */ } }
  return json({
    open: open && s.remaining > 0,
    soldOut: open && s.remaining === 0,
    env: env.PAYPAL_ENV === "live" ? "live" : "sandbox",
    clientId: open ? env.PAYPAL_CLIENT_ID : null,
    cap: CAP, sold: s.sold, remaining: s.remaining, priceCents: PRICE_CENTS, sizes: SIZES, countries: WORLD,
  });
}
