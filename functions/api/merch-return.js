// POST /api/merch-return { ref } - called by /merch/pay-return (pay-return.html) after PayPal sends the buyer back (Core2 POS flow).
// Settles the order by OUR ref (we do not depend on PayPal's return query parameters).
import { sameOrigin, configured, json } from "../_lib/merch.js";
import { REF_RE, settleByRef } from "../_lib/device.js";

export async function onRequestPost({ request, env }) {
  if (!configured(env)) return json({ error: "closed" }, 423);
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const ref = body && typeof body.ref === "string" ? body.ref : "";
  if (!REF_RE.test(ref)) return json({ error: "bad_ref" }, 400);
  const s = await settleByRef(env, ref);
  return json({ state: s.state, ...(s.why ? { why: s.why } : {}), ...(s.declined ? { declined: true } : {}), ...(s.unavailable ? { unavailable: true } : {}) });
}
