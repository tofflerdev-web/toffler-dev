// POST /api/merch-capture { id } - after the buyer approved in PayPal: re-check the order against OUR stored
// numbers and address country, then capture. A piece counts as sold only when PayPal says COMPLETED.
import { claimForCapture, getByPaypalId, setStatus, markPaid, checkApproved, sameOrigin, configured, accessToken, pp, euro, json } from "../_lib/merch.js";

export async function onRequestPost({ request, env }) {
  if (!configured(env)) return json({ error: "closed" }, 503);
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const id = body && typeof body.id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.id) ? body.id : null;
  if (!id) return json({ error: "bad_id" }, 400);
  const db = env.MERCH_DB;

  const row = await getByPaypalId(db, id);
  if (!row) return json({ error: "unknown_order" }, 404);
  if (row.status === "paid") return json({ ok: true, already: true });
  if (row.status === "capturing") return json({ ok: false, pending: true }, 202);
  if (!(await claimForCapture(db, id))) {
    if (row.status === "reserved") await setStatus(db, row.ref, "released");
    return json({ error: "expired_or_sold_out" }, 410);
  }

  try {
    const token = await accessToken(env);
    const got = await pp(env, "/v2/checkout/orders/" + id, { token });
    const why = got.status === 200 ? checkApproved(got.data, row) : "lookup_" + got.status;
    if (why) { await setStatus(db, row.ref, "released"); return json({ error: "order_check_failed", why }, 422); }

    const cap = await pp(env, "/v2/checkout/orders/" + id + "/capture", { method: "POST", token, body: {}, headers: { "PayPal-Request-Id": "cap-" + row.ref } });
    const unit = cap.data?.purchase_units?.[0];
    const c = unit?.payments?.captures?.[0];
    if (cap.status >= 400 || !c) {
      const declined = (cap.data?.details || []).some((d) => d.issue === "INSTRUMENT_DECLINED" || d.issue === "PAYER_ACTION_REQUIRED");
      if (declined) { await db.prepare("UPDATE orders SET status='reserved' WHERE ref=? AND status='capturing'").bind(row.ref).run(); return json({ error: "declined", retry: true }, 422); }
      return json({ ok: false, pending: true }, 202); // unknown: stays 'capturing' (counted); the webhook settles it
    }
    if (c.status === "COMPLETED" && c.amount?.value === euro(row.total_cents) && c.amount?.currency_code === "EUR") {
      const sh = unit.shipping, p = cap.data.payer;
      await markPaid(db, row.ref, {
        captureId: c.id, email: p?.email_address, name: sh?.name?.full_name || [p?.name?.given_name, p?.name?.surname].filter(Boolean).join(" "),
        ship: sh ? { name: sh.name?.full_name, address: sh.address } : null,
      });
      return json({ ok: true });
    }
    return json({ ok: false, pending: true }, 202); // PENDING etc.: stays counted until the webhook says COMPLETED
  } catch {
    return json({ ok: false, pending: true }, 202);
  }
}
