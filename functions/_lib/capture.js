// The ONE money path: verify an APPROVED PayPal order against what we stored, then capture it.
// Used by /api/merch-capture (web), /api/merch-return and /api/device-status (Core2 POS). Moved out of
// merch-capture.js 2026-12-14 with ONE fix: when the claim fails, the release is conditional on status='reserved'
// (the old unconditional release let a second settler overwrite the winner's 'capturing'; see the RACE test).
// Returns { status, body } so each caller decides how to present it.
import { claimForCapture, getByPaypalId, setStatus, markPaid, checkApproved, accessToken, pp, euro } from "./merch.js";

export async function captureOrder(env, id) {
  const db = env.MERCH_DB;
  const row = await getByPaypalId(db, id);
  if (!row) return { status: 404, body: { error: "unknown_order" } };
  if (row.status === "paid") return { status: 200, body: { ok: true, already: true } };
  if (row.status === "capturing") return { status: 202, body: { ok: false, pending: true } };
  if (!(await claimForCapture(db, id))) {
    // conditional: a concurrent settler may already have claimed it (reserved -> capturing); never overwrite that
    if (row.status === "reserved") await db.prepare("UPDATE orders SET status='released' WHERE ref=? AND status='reserved'").bind(row.ref).run();
    return { status: 410, body: { error: "expired_or_sold_out" } };
  }

  try {
    const token = await accessToken(env);
    const got = await pp(env, "/v2/checkout/orders/" + id, { token });
    const why = got.status === 200 ? checkApproved(got.data, row) : "lookup_" + got.status;
    if (why) { await setStatus(db, row.ref, "released"); return { status: 422, body: { error: "order_check_failed", why } }; }

    const cap = await pp(env, "/v2/checkout/orders/" + id + "/capture", { method: "POST", token, body: {}, headers: { "PayPal-Request-Id": "cap-" + row.ref } });
    const unit = cap.data?.purchase_units?.[0];
    const c = unit?.payments?.captures?.[0];
    if (cap.status >= 400 || !c) {
      const declined = (cap.data?.details || []).some((d) => d.issue === "INSTRUMENT_DECLINED" || d.issue === "PAYER_ACTION_REQUIRED");
      if (declined) { await db.prepare("UPDATE orders SET status='reserved' WHERE ref=? AND status='capturing'").bind(row.ref).run(); return { status: 422, body: { error: "declined", retry: true } }; }
      return { status: 202, body: { ok: false, pending: true } }; // unknown: stays 'capturing' (counted); the webhook settles it
    }
    if (c.status === "COMPLETED" && c.amount?.value === euro(row.total_cents) && c.amount?.currency_code === "EUR") {
      const sh = unit.shipping, p = cap.data.payer;
      await markPaid(db, row.ref, {
        captureId: c.id, email: p?.email_address, name: sh?.name?.full_name || [p?.name?.given_name, p?.name?.surname].filter(Boolean).join(" "),
        ship: sh ? { name: sh.name?.full_name, address: sh.address } : null,
      });
      return { status: 200, body: { ok: true } };
    }
    return { status: 202, body: { ok: false, pending: true } }; // PENDING etc.: stays counted until the webhook says COMPLETED
  } catch {
    return { status: 202, body: { ok: false, pending: true } };
  }
}
