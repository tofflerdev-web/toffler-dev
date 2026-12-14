// POST /api/merch-code { code } - tells the cart whether a BIGFATTY code is valid (nothing is stored here).
// The code never changes the tee price; it is recorded on the order by /api/merch-order.
import { promoCheck, sameOrigin, json } from "../_lib/merch.js";

export async function onRequestPost({ request }) {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (+(request.headers.get("content-length") || 0) > 512) return json({ error: "too_big" }, 413);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  if (!body || typeof body.code !== "string" || !body.code.trim()) return json({ error: "bad_code" }, 400);
  const p = promoCheck(body.code);
  if (!p.ok) return json({ error: p.error }, 400);
  return json({ ok: true, code: p.code, until: "2027-12-31" });
}
