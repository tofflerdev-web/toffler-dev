// POST /api/device-order { items:[{design,size,qty}], country } + header X-Device-Token
// Core2 POS: validate the cart (same rules as the web shop), hold the pieces, create the PayPal order and return the
// buyer's approval link (rendered as a QR on the device). The buyer approves on their own phone.
import { PICKUP, ppError, ppReason, validateCart, reserve, getByRef, setStatus, configured, accessToken, pp, orderBody, json } from "../_lib/merch.js";
import { deviceAuth, unauthorized, REF_RE } from "../_lib/device.js";

export async function onRequestPost({ request, env }) {
  if (!configured(env)) return json({ error: "closed" }, 423);
  const auth = await deviceAuth(request, env);
  if (!auth) return unauthorized();
  if (+(request.headers.get("content-length") || 0) > 4096) return json({ error: "too_big" }, 413);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  // pickup:true = sold in person: no shipping, no address. The client's country is ignored (validated as IT, then replaced).
  const pickup = !!body && typeof body === "object" && body.pickup === true;
  let cart = validateCart(pickup ? { ...body, country: "IT" } : body);
  if (!cart.ok) return json({ error: cart.error }, 400);
  if (pickup) cart = { ...cart, country: PICKUP, shipping: 0, total: cart.subtotal };

  // The DEVICE may choose the ref (a lowercase uuid). Then a lost or unreadable reply can never orphan a hold: the device knows the ref
  // it asked for and can send device-cancel with it. A ref that already exists is refused (409) and the existing order is left untouched.
  let ref = crypto.randomUUID();
  if (body.ref !== undefined) {
    if (typeof body.ref !== "string" || !REF_RE.test(body.ref)) return json({ error: "bad_ref" }, 400);
    ref = body.ref;
  }
  let held;
  try { held = await reserve(env.MERCH_DB, ref, cart, auth.key); }
  catch (e) {                                                    // the UNIQUE ref refused it: an existing order (even a paid one) is never touched or taken over
    if (body.ref !== undefined && (await getByRef(env.MERCH_DB, ref))) return json({ error: "ref_in_use" }, 409);
    throw e;
  }
  if (!held.ok) return json({ error: held.error, remaining: held.remaining ?? 0 }, 409);

  const origin = new URL(request.url).origin;
  const back = origin + "/merch/pay-return?ref=" + ref;
  try {
    const token = await accessToken(env);
    const r = await pp(env, "/v2/checkout/orders", { method: "POST", token, body: orderBody(ref, cart, { return: back, cancel: back + "&cancel=1" }), headers: { "PayPal-Request-Id": ref } });
    if ((r.status !== 201 && r.status !== 200) || !r.data?.id) throw ppError("paypal_create_" + r.status, r.data?.details?.[0]?.issue || r.data?.name);
    // PayPal Orders v2 with a payment_source answers PAYER_ACTION_REQUIRED + a link with rel "payer-action"
    // (developer.paypal.com .../orders-api/api-use-cases/standard). Take THAT link; never build one by hand.
    const link = (r.data.links || []).find((l) => l.rel === "payer-action" || l.rel === "approve");
    let href = null;
    try { const u = new URL(link?.href); if (u.protocol === "https:" && /(^|\.)paypal\.com$/.test(u.hostname)) href = u.toString(); } catch { /* none */ }
    if (!href) throw ppError("no_approval_link", "");
    await env.MERCH_DB.prepare("UPDATE orders SET paypal_order_id=? WHERE ref=?").bind(r.data.id, ref).run();
    const row = await getByRef(env.MERCH_DB, ref);
    return json({ ref, approveUrl: href, qty: cart.qty, subtotal: cart.subtotal, shipping: cart.shipping, total: cart.total, expiresAt: row.expires_at, ttlSec: Math.max(0, Math.floor((row.expires_at - Date.now()) / 1000)), ...(pickup ? { pickup: true } : {}) });
  } catch (e) {
    await setStatus(env.MERCH_DB, ref, "released");
    const reason = ppReason(e);
    console.error("device-order paypal failure: " + reason);
    return json({ error: "paypal_unavailable", reason }, 424);
  }
}
