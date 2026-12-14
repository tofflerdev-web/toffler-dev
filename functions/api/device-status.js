// GET /api/device-status?ref=<uuid>[&settle=1] + header X-Device-Token
// State word only (waiting | confirming | paid | expired | refunded | unknown) - never a name, email or address.
// settle=1 (the device sends it every few polls) also settles an order the buyer approved but never returned from.
import { getByRef, json } from "../_lib/merch.js";
import { deviceAuth, unauthorized, REF_RE, stateOf, settleByRef } from "../_lib/device.js";

export async function onRequestGet({ request, env }) {
  if (!env.MERCH_DB) return json({ error: "closed" }, 423);
  if (!(await deviceAuth(request, env))) return unauthorized();
  const u = new URL(request.url);
  const ref = u.searchParams.get("ref") || "";
  if (!REF_RE.test(ref)) return json({ error: "bad_ref" }, 400);
  if (u.searchParams.get("settle") === "1") {
    const s = await settleByRef(env, ref);
    return json({ state: s.state, ...(s.why ? { why: s.why } : {}), ...(s.declined ? { declined: true } : {}) });
  }
  const row = await getByRef(env.MERCH_DB, ref);
  return json({ state: stateOf(row) });
}
