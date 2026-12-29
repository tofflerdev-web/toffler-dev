// POST /api/merch-withdraw { key, name, email, paypal?, designs?, lang } - saves an online withdrawal statement, then emails the receipt.
// Any answer without ok:true means NOT registered; the page then offers a ready-made email instead.
import { sameOrigin, json } from "../_lib/merch.js";
import { parse, save, netHash, sendReceipt, receiptText } from "../_lib/withdraw.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!env.MERCH_DB) return json({ error: "unavailable" }, 503);
  const raw = await request.text();
  if (raw.length > 2048) return json({ error: "too_big" }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "bad_request" }, 400); }
  const w = parse(body);
  if (!w.ok) return json({ error: w.error }, 400);
  let saved;
  try { saved = await save(env.MERCH_DB, w, await netHash(request)); }
  catch (e) { console.error("withdraw save: " + (e?.message || "error").slice(0, 120)); return json({ error: "unavailable" }, 503); }
  if (!saved) return json({ error: "too_many" }, 429);
  let status = saved.row.receipt_status;
  if (status === "new") {                       // saved already: an email problem must never turn this into an error
    try { status = await sendReceipt(env, saved.row); } catch (e) { console.error("withdraw receipt: " + (e?.name || "error")); status = "failed"; }
  }
  return json({ ok: true, id: saved.row.id, receipt: status === "sent" ? "sent" : "delayed", text: receiptText(saved.row) });
}
