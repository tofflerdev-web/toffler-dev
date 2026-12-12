// POST /api/merch-webhook - PayPal notifications. Only used as the safety net behind merch-capture.
// Signature is verified with PayPal itself (PAYPAL_WEBHOOK_ID); anything unverified gets 400 and changes nothing.
// COMPLETED settles a capture we could not confirm in the browser; DENIED/REFUNDED/REVERSED give the pieces back.
import { verifyWebhook, getByPaypalId, getByRef, markPaid, setStatus, euro } from "../_lib/merch.js";

const OK = (t = "ok") => new Response(t, { status: 200 });

export async function onRequestPost({ request, env }) {
  if (!env.MERCH_DB || !env.PAYPAL_CLIENT_SECRET) return new Response("closed", { status: 503 });
  const raw = await request.text();
  if (raw.length > 100_000) return new Response("too big", { status: 413 });
  const ev = await verifyWebhook(env, request, raw);
  if (!ev) return new Response("bad signature", { status: 400 });

  const r = ev.resource || {};
  const orderId = r.supplementary_data?.related_ids?.order_id;
  const db = env.MERCH_DB;
  const row = (orderId && (await getByPaypalId(db, orderId))) || (r.custom_id && (await getByRef(db, r.custom_id)));
  if (!row) return OK("unknown order");

  switch (ev.event_type) {
    case "PAYMENT.CAPTURE.COMPLETED":
      if (r.amount?.value === euro(row.total_cents) && r.amount?.currency_code === "EUR") {
        await markPaid(db, row.ref, { captureId: r.id });
      }
      break;
    case "PAYMENT.CAPTURE.DENIED":
      if (row.status !== "paid") await setStatus(db, row.ref, "released");
      break;
    case "PAYMENT.CAPTURE.REFUNDED":
    case "PAYMENT.CAPTURE.REVERSED":
      await setStatus(db, row.ref, "refunded");
      break;
  }
  return OK();
}
