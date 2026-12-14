// GET /api/merch-promo-feed - PAID orders that carry a BIGFATTY code, for the operator's Pi poller (Desktop file + alert).
// Bearer token. Pages stores only its SHA-256 (secret MERCH_FEED_TOKEN_SHA256, 64 lowercase hex), so the real token lives
// ONLY on the operator's Pi; the digests are compared in constant time. Missing/malformed hash = 503 (closed).
// Not same-origin: the Pi calls it. Never cached, never indexed. At most 35 tees exist, so the list is tiny.
import { json } from "../_lib/merch.js";

async function sha256hex(s) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join(""); }
export async function tokenOk(env, header) {
  const want = env.MERCH_FEED_TOKEN_SHA256;
  if (typeof want !== "string" || !/^[0-9a-f]{64}$/.test(want)) return null;     // not configured
  const m = /^Bearer ([A-Za-z0-9_-]{32,200})$/.exec(header || "");
  const a = await sha256hex(m ? m[1] : "");
  let d = m ? 0 : 1;
  for (let i = 0; i < 64; i++) d |= a.charCodeAt(i) ^ want.charCodeAt(i);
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
