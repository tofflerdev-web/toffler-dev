// POST /api/merch-capture - the buyer approved in the PayPal popup; verify the approved order against the stored
// numbers and address country, then capture. A piece counts as sold only when PayPal says COMPLETED.
// The money logic lives in _lib/capture.js (shared with the Core2 POS return path).
import { sameOrigin, configured, json } from "../_lib/merch.js";
import { captureOrder } from "../_lib/capture.js";

export async function onRequestPost({ request, env }) {
  if (!configured(env)) return json({ error: "closed" }, 423);
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const id = body && typeof body.id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.id) ? body.id : null;
  if (!id) return json({ error: "bad_id" }, 400);
  const r = await captureOrder(env, id);
  return json(r.body, r.status);
}
