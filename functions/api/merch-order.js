// POST /api/merch-order - validate the cart, hold the pieces (atomic), create the PayPal order. Returns { id }.
import { ppError, ppReason, validateCart, promoCheck, reserve, setStatus, ipHash, sameOrigin, configured, accessToken, pp, orderBody, json } from "../_lib/merch.js";

export async function onRequestPost({ request, env }) {
  if (!configured(env)) return json({ error: "closed" }, 423);
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (+(request.headers.get("content-length") || 0) > 4096) return json({ error: "too_big" }, 413);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const cart = validateCart(body);
  if (!cart.ok) return json({ error: cart.error }, 400);

  const promo = promoCheck(body.code);   // optional BIGFATTY code: recorded on the order, never changes the price
  if (!promo.ok) return json({ error: promo.error }, 400);

  const ref = crypto.randomUUID();
  const held = await reserve(env.MERCH_DB, ref, cart, await ipHash(request), Date.now(), promo.code);
  if (!held.ok) return json({ error: held.error, remaining: held.remaining ?? 0 }, 409);

  try {
    const token = await accessToken(env);
    const r = await pp(env, "/v2/checkout/orders", { method: "POST", token, body: orderBody(ref, cart), headers: { "PayPal-Request-Id": ref } });
    // PayPal answers 201 normally but 200 when the order carries a payment_source (PAYER_ACTION_REQUIRED): both are a created order
    if ((r.status !== 201 && r.status !== 200) || !r.data?.id) throw ppError("paypal_create_" + r.status, r.data?.details?.[0]?.issue || r.data?.name);
    await env.MERCH_DB.prepare("UPDATE orders SET paypal_order_id=? WHERE ref=?").bind(r.data.id, ref).run();
    return json({ id: r.data.id, total: cart.total, shipping: cart.shipping });
  } catch (e) {
    await setStatus(env.MERCH_DB, ref, "released"); // PayPal failed: give the pieces back at once
    const reason = ppReason(e);
    console.error("merch-order paypal failure: " + reason);   // visible in the Pages function logs; never contains a secret
    // 424, not 502/504: Cloudflare swaps a 502/504 from a function for its own error page and drops our JSON body
    return json({ error: "paypal_unavailable", reason }, 424);
  }
}
