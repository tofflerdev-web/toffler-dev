// POST /api/device-cancel { ref } - give the held pieces back (the buyer walked away, or pressed Cancel in PayPal).
// Allowed for the device (token) or for our own return page (same origin; the ref is an unguessable uuid).
// It only moves reserved -> released: a paid / capturing order is never touched.
import { sameOrigin, getByRef, json } from "../_lib/merch.js";
import { deviceAuth, REF_RE, stateOf, releaseHold } from "../_lib/device.js";

export async function onRequestPost({ request, env }) {
  if (!env.MERCH_DB) return json({ error: "closed" }, 423);
  if (!((await deviceAuth(request, env)) || sameOrigin(request))) return json({ error: "forbidden" }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const ref = body && typeof body.ref === "string" ? body.ref : "";
  if (!REF_RE.test(ref)) return json({ error: "bad_ref" }, 400);
  const released = await releaseHold(env.MERCH_DB, ref);
  return json({ ok: true, released, state: stateOf(await getByRef(env.MERCH_DB, ref)) });
}
