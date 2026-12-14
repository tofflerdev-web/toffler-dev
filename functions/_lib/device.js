// Core2 POS (mobile shop) helpers. Everything here is ADDITIVE: the web checkout never imports this file.
// Money safety is unchanged: prices/stock/cap come from merch.js, the capture from capture.js.
import { getByRef, accessToken, pp, json } from "./merch.js";
import { captureOrder } from "./capture.js";

export const REF_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function sha(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

// Constant-time token check. Fails CLOSED: no DEVICE_TOKEN secret (or a short one) = no device can order.
// Returns { key } (the per-device hold key; web buyers keep their own per-IP limit) or null.
export async function deviceAuth(request, env) {
  const want = typeof env.DEVICE_TOKEN === "string" ? env.DEVICE_TOKEN.trim() : "";
  if (want.length < 24) return null;
  const got = request.headers.get("X-Device-Token") || "";
  const a = await sha("dev|" + want), b = await sha("dev|" + got);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  if (d !== 0) return null;
  return { key: "dev:" + [...a].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("") };
}

// What a device (or the return page) is allowed to learn about an order: a state word, never a name/email/address.
export function stateOf(row, now = Date.now()) {
  if (!row) return "unknown";
  switch (row.status) {
    case "paid": return "paid";
    case "capturing": return "confirming";
    case "refunded": return "refunded";
    case "reserved": return row.expires_at > now ? "waiting" : "expired";
    default: return "expired";   // released
  }
}

export const publicOrder = (row, now = Date.now()) => ({
  ref: row.ref, state: stateOf(row, now), total: row.total_cents, expiresAt: row.expires_at,
});

// Settle an order by OUR ref: look the PayPal order up and capture it ONLY if the buyer already approved it.
// (captureOrder alone would release the hold of a not-yet-approved order, so it must never be called blind.)
// This is what saves the sale when the buyer pays on the phone but never returns to our page.
export async function settleByRef(env, ref, now = Date.now()) {
  const db = env.MERCH_DB;
  const row = await getByRef(db, ref);
  if (!row) return { state: "unknown" };
  if (row.status !== "reserved" || !row.paypal_order_id) return { state: stateOf(row, now) };
  try {
    const token = await accessToken(env);
    const got = await pp(env, "/v2/checkout/orders/" + row.paypal_order_id, { token });
    if (got.status !== 200 || got.data?.status !== "APPROVED") return { state: stateOf(row, now) };
    const r = await captureOrder(env, row.paypal_order_id);
    const fresh = await getByRef(db, ref);
    return { state: stateOf(fresh, now), why: r.body?.why, declined: r.body?.error === "declined" };
  } catch {
    return { state: stateOf(row, now), unavailable: true };
  }
}

// reserved -> released ONLY. Never touches capturing/paid/refunded: money states are not ours to undo here.
export async function releaseHold(db, ref) {
  const res = await db.prepare("UPDATE orders SET status='released' WHERE ref=? AND status='reserved'").bind(ref).run();
  return res.meta.changes === 1;
}

export const unauthorized = () => json({ error: "unauthorized" }, 401);
