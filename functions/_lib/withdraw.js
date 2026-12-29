// Online withdrawal function for the tee shop (Directive 2011/83/EU art. 11a, art. 54-bis Codice del Consumo).
//  - a valid statement is ALWAYS saved, before any email; limits may stop the email, never the request (only a per-IP flood is refused)
//  - it never touches `orders`, never calls PayPal, never refunds: the operator does that by hand
//  - the browser never learns whether an order matched, and the receipt never contains the return address
//  - it does not depend on MERCH_OPEN: the right outlives the tee run
import { DESIGNS, ipHash } from "./merch.js";

export const CONTACT = "tofflerdev@proton.me";
export const FROM = "toffler.dev <recesso@toffler.dev>";
export const MAX_PER_IP_DAY = 20;
export const MAX_MAIL_PER_ADDRESS_DAY = 2;
export const MAX_MAIL_PER_IP_DAY = 5;     // one connection must not use up everybody's receipts
export const MAX_MAIL_PER_DAY = 20;
const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

// The name is printed in an email to an address nobody has verified: letters of any script, but nothing a mail client turns into a link.
export function cleanName(v) {
  return String(v).normalize("NFC").replace(/[^\p{L}\p{M}\p{N} .,'’()-]/gu, " ").replace(/\.(?=\S)/g, ". ").replace(/\s+/g, " ").trim();
}

export function parse(b) {
  const bad = (field) => ({ ok: false, error: "bad_" + field });
  if (!b || typeof b !== "object" || Array.isArray(b)) return bad("request");
  if (typeof b.key !== "string" || !UUID.test(b.key)) return bad("request");
  if (typeof b.name !== "string" || b.name.length > 100) return bad("name");
  const name = cleanName(b.name);
  if (!/\p{L}/u.test(name)) return bad("name");
  const email = typeof b.email === "string" ? b.email.trim() : "";
  if (email.length > 254 || !EMAIL.test(email)) return bad("email");
  // help to find the order, never a condition: an odd value is trimmed, not refused
  const paypal = typeof b.paypal === "string" ? b.paypal.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 40) || null : null;
  const designs = b.designs === undefined ? [] : b.designs;
  if (!Array.isArray(designs) || designs.length > 5 || designs.some((d) => typeof d !== "string" || !Object.hasOwn(DESIGNS, d))) return bad("designs");
  return { ok: true, key: b.key, name, email, paypal, designs: [...new Set(designs)], lang: b.lang === "it" ? "it" : "en" };
}

// IPv6 customers own a whole /64, so the limits count the /64, not the single address.
export function netOf(ip) {
  if (!ip.includes(":")) return ip;
  const [a, b] = ip.toLowerCase().split("::"), l = a ? a.split(":") : [], r = b ? b.split(":") : [];
  const g = b === undefined ? l : [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill("0"), ...r];
  return g.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}
export const netHash = (request) => ipHash({ headers: { get: () => netOf(request.headers.get("CF-Connecting-IP") || "") } });

// Returns { row, fresh } or null when this connection already sent MAX_PER_IP_DAY requests today.
export async function save(db, w, ipHash, now = Date.now()) {
  const find = () => db.prepare("SELECT * FROM withdrawals WHERE client_key=? AND email=?").bind(w.key, w.email).first();
  await db.prepare("UPDATE withdrawals SET ip_hash=NULL WHERE ip_hash IS NOT NULL AND created_at<?").bind(now - 30 * DAY).run();
  const r = await db.prepare(
    `INSERT OR IGNORE INTO withdrawals (id,client_key,created_at,name,email,paypal_ref,designs,lang,ip_hash)
     SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM withdrawals WHERE ip_hash=? AND created_at>?) < ?`
  ).bind(crypto.randomUUID(), w.key, now, w.name, w.email, w.paypal, JSON.stringify(w.designs), w.lang, ipHash, ipHash, now - DAY, MAX_PER_IP_DAY).run();
  const row = await find();
  return row ? { row, fresh: r.meta.changes === 1 } : null;
}

export function when(ms, lang) {
  return new Intl.DateTimeFormat(lang === "it" ? "it-IT" : "en-GB", { timeZone: "Europe/Rome", dateStyle: "long", timeStyle: "long" }).format(new Date(ms))
    + " (" + new Date(ms).toISOString() + ")";
}

// Built ONLY from the stored row, so every copy of a receipt is identical.
export function receiptText(row) {
  const list = JSON.parse(row.designs).map((d) => DESIGNS[d]).join(", "), at = when(row.created_at, row.lang);
  return (row.lang === "it" ? [
    "Abbiamo ricevuto la tua dichiarazione di recesso.", "",
    "LA TUA DICHIARAZIONE",
    "Recedo dal contratto di acquisto concluso su toffler.dev.",
    "Maglie: " + (list || "tutto l'ordine"), "Nome: " + row.name, "Email per la conferma: " + row.email,
    ...(row.paypal_ref ? ["Numero PayPal: " + row.paypal_ref] : []),
    "Inviata il: " + at, "Numero richiesta: " + row.id, "",
    "COSA SUCCEDE ORA",
    "1. Ti scriviamo noi con l'indirizzo per il reso.",
    "2. Rispedisci la maglia entro 14 giorni da questa dichiarazione. Le spese di rispedizione sono a tuo carico, tranne se la maglia è difettosa o sbagliata.",
    "3. Il rimborso segue le condizioni su https://toffler.dev/merch/shipping#returns", "",
    "Non hai inviato tu questa richiesta? Rispondi a questa email e la annulliamo.",
    "toffler.dev, " + CONTACT,
  ] : [
    "We have received your withdrawal statement.", "",
    "YOUR STATEMENT",
    "I withdraw from the purchase contract concluded on toffler.dev.",
    "Tees: " + (list || "the whole order"), "Name: " + row.name, "Email for the confirmation: " + row.email,
    ...(row.paypal_ref ? ["PayPal number: " + row.paypal_ref] : []),
    "Submitted: " + at, "Request number: " + row.id, "",
    "WHAT HAPPENS NOW",
    "1. We write to you with the return address.",
    "2. Send the tee back within 14 days of this statement. You pay the return postage, unless the tee is faulty or wrong.",
    "3. The refund follows the terms at https://toffler.dev/merch/shipping#returns", "",
    "Did you not send this request? Reply to this email and we cancel it.",
    "toffler.dev, " + CONTACT,
  ]).join("\n");
}

// One claim per row, so two parallel calls can never send twice. Two attempts, then the operator answers by hand (the Pi file says so).
export async function sendReceipt(env, row, now = Date.now()) {
  const db = env.MERCH_DB, set = (s) => db.prepare("UPDATE withdrawals SET receipt_status=? WHERE id=?").bind(s, row.id).run();
  const key = String(env.RESEND_API_KEY || "").trim();
  const claim = await db.prepare(
    `UPDATE withdrawals SET receipt_status='sending' WHERE id=? AND receipt_status='new'
       AND (SELECT COUNT(*) FROM withdrawals w WHERE lower(w.email)=lower(?) AND w.receipt_status IN ('sending','sent') AND w.created_at>?) < ?
       AND (SELECT COUNT(*) FROM withdrawals w WHERE w.ip_hash=? AND w.receipt_status IN ('sending','sent') AND w.created_at>?) < ?
       AND (SELECT COUNT(*) FROM withdrawals w WHERE w.receipt_status IN ('sending','sent') AND w.created_at>?) < ?`
  ).bind(row.id, row.email, now - DAY, MAX_MAIL_PER_ADDRESS_DAY, row.ip_hash, now - DAY, MAX_MAIL_PER_IP_DAY, now - DAY, MAX_MAIL_PER_DAY).run();
  if (claim.meta.changes !== 1) {
    await db.prepare("UPDATE withdrawals SET receipt_status='held' WHERE id=? AND receipt_status='new'").bind(row.id).run();
    return (await db.prepare("SELECT receipt_status AS s FROM withdrawals WHERE id=?").bind(row.id).first())?.s;
  }
  if (!key) { await set("failed"); return "failed"; }
  const body = JSON.stringify({ from: FROM, to: [row.email], bcc: [CONTACT], reply_to: CONTACT, text: receiptText(row),
    subject: row.lang === "it" ? "Ricevuta della tua dichiarazione di recesso" : "Receipt of your withdrawal statement" });
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(8000), body,
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "Idempotency-Key": "withdraw-" + row.id } });
      if (r.ok) { await set("sent"); return "sent"; }
      console.error("withdraw receipt: resend " + r.status);
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { console.error("withdraw receipt: " + (e?.name || "error")); }
  }
  await set("failed"); return "failed";
}
