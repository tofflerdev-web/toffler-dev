// GET /api/merch-promo-feed - PAID orders that carry a BIGFATTY code, for the operator's Pi poller (Desktop file + alert).
// Bearer token (Pages secret MERCH_FEED_TOKEN), compared in constant time. No token configured = 503 (closed).
// Not same-origin: the Pi calls it. Never cached, never indexed. At most 35 tees exist, so the list is tiny.
import { json } from "../_lib/merch.js";

async function digest(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
export async function tokenOk(env, header) {
  const want = env.MERCH_FEED_TOKEN;
  if (typeof want !== "string" || want.length < 32) return null;                 // not configured
  const m = /^Bearer ([A-Za-z0-9_-]{32,200})$/.exec(header || "");
  const a = await digest(m ? m[1] : ""), b = await digest(want);
  let d = m ? 0 : 1;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
const euro = (c) => (c / 100).toFixed(2);

export async function onRequestGet({ request, env }) {
  const ok = await tokenOk(env, request.headers.get("Authorization"));
  if (ok === null || !env.MERCH_DB) return json({ error: "closed" }, 503);
  if (!ok) return json({ error: "unauthorized" }, 401);
  const rows = (await env.MERCH_DB.prepare(
    `SELECT ref,paypal_order_id,capture_id,promo_code,items,qty,country,subtotal_cents,shipping_cents,total_cents,payer_name,payer_email,ship_json,paid_at
     FROM orders WHERE status='paid' AND promo_code IS NOT NULL ORDER BY paid_at ASC LIMIT 200`).all()).results || [];
  const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
  return json({ v: 1, orders: rows.map((r) => ({
    ref: r.ref, paypalOrderId: r.paypal_order_id, captureId: r.capture_id, code: r.promo_code,
    items: parse(r.items), qty: r.qty, country: r.country,
    subtotal: euro(r.subtotal_cents), shipping: euro(r.shipping_cents), total: euro(r.total_cents), currency: "EUR",
    name: r.payer_name, email: r.payer_email, ship: parse(r.ship_json), paidAt: r.paid_at,
  })) });
}
