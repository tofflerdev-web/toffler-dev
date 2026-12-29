// GET /api/merch-withdraw-feed?after=<seq> - withdrawal requests for the operator's Pi poller (Desktop file + alert).
// Same bearer token as merch-promo-feed. Oldest first from the cursor, so junk can never hide a later real request.
// Rows younger than 2 minutes wait, together with everything after them: the receipt status is final and the cursor never skips one.
import { json } from "../_lib/merch.js";
import { receiptText } from "../_lib/withdraw.js";
import { tokenOk } from "./merch-promo-feed.js";

export async function onRequestGet({ request, env }) {
  const ok = await tokenOk(env, request.headers.get("Authorization"));
  if (ok === null || !env.MERCH_DB) return json({ error: "closed" }, 503);
  if (!ok) return json({ error: "unauthorized" }, 401);
  const after = Number(new URL(request.url).searchParams.get("after") || 0);
  if (!Number.isSafeInteger(after) || after < 0) return json({ error: "bad_after" }, 400);
  const db = env.MERCH_DB;
  const rows = (await db.prepare(
    `SELECT * FROM withdrawals WHERE seq>? AND seq<(SELECT COALESCE(MIN(seq),9007199254740991) FROM withdrawals WHERE created_at>?) ORDER BY seq LIMIT 50`
  ).bind(after, Date.now() - 120_000).all()).results || [];
  const out = [];
  for (const r of rows) {
    // a hint for the operator, not proof: webhook-settled orders have no email and buyers may type another number
    const m = (await db.prepare(
      `SELECT ref,status,items,country,total_cents,shipping_cents,capture_id,paid_at FROM orders
       WHERE status IN ('paid','refunded') AND (lower(payer_email)=lower(?) OR (? IS NOT NULL AND ? IN (paypal_order_id,capture_id))) ORDER BY paid_at DESC LIMIT 5`
    ).bind(r.email, r.paypal_ref, r.paypal_ref).all()).results || [];
    out.push({ seq: r.seq, id: r.id, at: r.created_at, name: r.name, email: r.email, paypal: r.paypal_ref, designs: JSON.parse(r.designs), lang: r.lang,
      receipt: r.receipt_status, text: receiptText(r),
      orders: m.map((o) => ({ ref: o.ref, status: o.status, items: JSON.parse(o.items), country: o.country, totalCents: o.total_cents, shippingCents: o.shipping_cents, captureId: o.capture_id, paidAt: o.paid_at })) });
  }
  return json({ v: 1, withdrawals: out });
}
