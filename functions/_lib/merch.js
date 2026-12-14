// Shared logic for the toffler.dev limited tee run (Cloudflare Pages Functions, D1, PayPal REST).
// Rules (operator, 2026-12-12): EUR 30 per tee, shipping EUR 10 Italy / EUR 49 Europe,
// free shipping from EUR 100 (Italy) / EUR 200 (Europe), 35 pieces in TOTAL across all designs and sizes.
//
// Safety design:
//  - prices, shipping and totals are computed HERE; the browser only sends design/size/qty/country
//  - the 35-piece cap is enforced inside ONE atomic INSERT (no read-then-write race)
//  - a piece is only counted as sold after PayPal says the capture is COMPLETED for the exact amount
//  - MERCH_OPEN must be "1" or every order endpoint answers 503 (kill switch; fails closed)

export const CAP = 35;
export const PRICE_CENTS = 3000;
export const SIZES = ["S", "M", "L", "XL"];
export const DESIGNS = { ricebowl: "Rice Bowl Tee #1", maid: "Maid Tee #2", cheer: "Cheer Tee #3", noodle: "Noodle Cup Tee #4", logo: "Toffler Logo Tee #5" };
// In-person sale (Core2 POS): the seller hands the tee over, so no shipping and no address from PayPal.
// "XX" is not an ISO country and not in WORLD, so validateCart() (the web checkout) can never produce it.
export const PICKUP = "XX";
export const MAX_QTY_PER_ORDER = 10;
export const RESERVE_MINUTES = 20;
export const MAX_ACTIVE_PER_IP = 3;
export const FREE_ITALY_CENTS = 10000;
export const FREE_EUROPE_CENTS = 20000;
const SHIP_ITALY = 1000;
const SHIP_EUROPE = 4900;
export const FREE_WORLD_CENTS = 25000;   // rest-of-world terms confirmed by the operator 2026-12-13
const SHIP_WORLD = 5900;
export const EUROPE = ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE","IS","LI","NO","CH","GB","MC","SM"];
// Every ISO 3166-1 country PayPal can ship to, minus the embargoed ones (CU IR KP SY RU BY).
export const WORLD = ("AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY " +
  "HK HN HR HT HU ID IE IL IM IN IQ IS IT JE JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ " +
  "NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
  "UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" ");

const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
// ---- BIGFATTY promo code: a service offer (custom app), NEVER a price change on the tees. The code is only
// recorded on the order; the Pi poller turns paid orders that carry it into an alert + a Desktop file.
export const PROMO_CODE = "BIGFATTY";
export const PROMO_UNTIL_MS = Date.UTC(2027, 11, 31, 22, 59, 59, 999); // 31 Dec 2027 23:59:59.999 CET (UTC+1 in winter)
export function promoCheck(raw, now = Date.now()) {
  if (raw === undefined || raw === null || raw === "") return { ok: true, code: null };   // no code: normal checkout
  if (typeof raw !== "string" || raw.length > 40 || !/^[A-Za-z]+$/.test(raw.trim())) return { ok: false, error: "bad_code" };
  if (raw.trim().toUpperCase() !== PROMO_CODE) return { ok: false, error: "bad_code" };
  if (now > PROMO_UNTIL_MS) return { ok: false, error: "code_expired" };
  return { ok: true, code: PROMO_CODE };
}

export const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: HEADERS });
export const euro = (cents) => (cents / 100).toFixed(2);

export function shippingCents(country, subtotal) {
  if (country === "IT") return subtotal >= FREE_ITALY_CENTS ? 0 : SHIP_ITALY;
  if (EUROPE.includes(country)) return subtotal >= FREE_EUROPE_CENTS ? 0 : SHIP_EUROPE;
  if (WORLD.includes(country)) return subtotal >= FREE_WORLD_CENTS ? 0 : SHIP_WORLD;
  return null;
}

// Returns { ok:true, items, qty, subtotal, shipping, total, country } or { ok:false, error }.
export function validateCart(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.items)) return { ok: false, error: "bad_cart" };
  const country = typeof body.country === "string" ? body.country.toUpperCase() : "";
  if (!/^[A-Z]{2}$/.test(country)) return { ok: false, error: "bad_country" };
  if (body.items.length < 1 || body.items.length > 8) return { ok: false, error: "bad_cart" };
  const merged = new Map();
  for (const it of body.items) {
    if (!it || typeof it !== "object") return { ok: false, error: "bad_cart" };
    const { design, size, qty } = it;
    if (!Object.hasOwn(DESIGNS, design) || !SIZES.includes(size)) return { ok: false, error: "bad_item" };
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_ORDER) return { ok: false, error: "bad_qty" };
    const k = design + "|" + size;
    merged.set(k, (merged.get(k) || 0) + qty);
  }
  const items = [...merged].map(([k, qty]) => { const [design, size] = k.split("|"); return { design, size, qty }; });
  const qty = items.reduce((n, i) => n + i.qty, 0);
  if (qty > MAX_QTY_PER_ORDER) return { ok: false, error: "bad_qty" };
  const subtotal = qty * PRICE_CENTS;
  const shipping = shippingCents(country, subtotal);
  if (shipping === null) return { ok: false, error: "country_not_served" };
  return { ok: true, items, qty, subtotal, shipping, total: subtotal + shipping, country };
}

// ---- stock -------------------------------------------------------------------------------------
const TAKEN = "(status IN ('paid','capturing') OR (status='reserved' AND expires_at>?))";

export async function stock(db, now = Date.now()) {
  const r = await db.prepare(`SELECT COALESCE(SUM(qty),0) AS n FROM orders WHERE ${TAKEN}`).bind(now).first();
  const taken = Number(r?.n || 0);
  const p = await db.prepare("SELECT COALESCE(SUM(qty),0) AS n FROM orders WHERE status IN ('paid','capturing')").first();
  return { cap: CAP, sold: Number(p?.n || 0), taken, remaining: Math.max(0, CAP - taken) };
}

// Atomic: inserts only if pieces are left AND this client has fewer than MAX_ACTIVE_PER_IP live holds.
export async function reserve(db, ref, cart, ipHash, now = Date.now(), promoCode = null) {
  // With no code the INSERT is byte-for-byte the old one (so checkout cannot break if the promo_code column is missing).
  const withPromo = promoCode !== null;
  const res = await db.prepare(
    `INSERT INTO orders (ref,status,qty,items,country,subtotal_cents,shipping_cents,total_cents,ip_hash,created_at,expires_at${withPromo ? ",promo_code" : ""})
     SELECT ?,'reserved',?,?,?,?,?,?,?,?,?${withPromo ? ",?" : ""}
     WHERE (SELECT COALESCE(SUM(qty),0) FROM orders WHERE ${TAKEN}) + ? <= ?
       AND (SELECT COUNT(*) FROM orders WHERE ip_hash=? AND status='reserved' AND expires_at>?) < ?`
  ).bind(ref, cart.qty, JSON.stringify(cart.items), cart.country, cart.subtotal, cart.shipping, cart.total,
         ipHash, now, now + RESERVE_MINUTES * 60_000, ...(withPromo ? [promoCode] : []), now, cart.qty, CAP, ipHash, now, MAX_ACTIVE_PER_IP).run();
  if (res.meta.changes === 1) return { ok: true };
  const s = await stock(db, now);
  return { ok: false, error: s.remaining < cart.qty ? (s.remaining === 0 ? "sold_out" : "not_enough_left") : "too_many_holds", remaining: s.remaining };
}

// reserved -> capturing, only while the hold is alive, or (if it lapsed) only if pieces are still free.
export async function claimForCapture(db, paypalOrderId, now = Date.now()) {
  const res = await db.prepare(
    `UPDATE orders SET status='capturing'
     WHERE paypal_order_id=? AND status='reserved'
       AND (expires_at>? OR (SELECT COALESCE(SUM(o.qty),0) FROM orders o WHERE o.ref<>orders.ref AND (o.status IN ('paid','capturing') OR (o.status='reserved' AND o.expires_at>?))) + qty <= ?)`
  ).bind(paypalOrderId, now, now, CAP).run();
  return res.meta.changes === 1;
}

export const getByPaypalId = (db, id) => db.prepare("SELECT * FROM orders WHERE paypal_order_id=?").bind(id).first();
export const getByRef = (db, ref) => db.prepare("SELECT * FROM orders WHERE ref=?").bind(ref).first();
export const setStatus = (db, ref, status) => db.prepare("UPDATE orders SET status=? WHERE ref=?").bind(status, ref).run();

export async function markPaid(db, ref, info, now = Date.now()) {
  // Money is the truth: a completed capture is counted even if the hold had lapsed. Never un-refund.
  return db.prepare(
    `UPDATE orders SET status='paid', capture_id=?, payer_name=?, payer_email=?, ship_json=?, paid_at=?
     WHERE ref=? AND status IN ('reserved','capturing','released')`
  ).bind(info.captureId || null, info.name || null, info.email || null, info.ship ? JSON.stringify(info.ship) : null, now, ref).run();
}

export async function ipHash(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("merch|" + ip));
  return [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function sameOrigin(request) {
  const o = request.headers.get("Origin");
  if (!o) return false;
  try { return new URL(o).host === new URL(request.url).host; } catch { return false; }
}

export function configured(env) {
  return env.MERCH_OPEN === "1" && !!env.MERCH_DB && !!env.PAYPAL_CLIENT_ID && !!env.PAYPAL_CLIENT_SECRET;
}

// ---- PayPal REST -------------------------------------------------------------------------------
export const ppBase = (env) => (env.PAYPAL_ENV === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");

export async function pp(env, path, { method = "GET", body, headers = {}, token } = {}) {
  const r = await fetch(ppBase(env) + path, {
    method, signal: AbortSignal.timeout(15_000),
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: "Bearer " + token } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch { /* empty body */ }
  return { status: r.status, data };
}

// An Error that carries a short, secret-free reason string (PayPal error name / issue code) for the operator.
export function ppError(code, detail) {
  const e = new Error(code); e.detail = typeof detail === "string" ? detail.replace(/[^A-Za-z0-9_ .:-]/g, "").slice(0, 80) : "";
  return e;
}
export const ppReason = (e) => (e && e.message ? String(e.message).replace(/[^A-Za-z0-9_ .:-]/g, "").slice(0, 60) : "unknown") + (e && e.detail ? " " + e.detail : "");

export async function accessToken(env) {
  const r = await fetch(ppBase(env) + "/v1/oauth2/token", {
    method: "POST", signal: AbortSignal.timeout(15_000),
    // trim: a pasted secret with a trailing newline/space is a classic silent 401
    headers: { Authorization: "Basic " + btoa(String(env.PAYPAL_CLIENT_ID).trim() + ":" + String(env.PAYPAL_CLIENT_SECRET).trim()), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!r.ok) {
    let d = null; try { d = await r.json(); } catch { /* empty body */ }
    throw ppError("paypal_auth_" + r.status, d?.error);          // e.g. invalid_client = wrong id/secret pair or wrong live/sandbox
  }
  return (await r.json()).access_token;
}

const WEB_URLS = { return: "https://toffler.dev/merch/", cancel: "https://toffler.dev/merch/" };
// urls: where PayPal sends the buyer after approving / cancelling. Default = the web shop page (unchanged behaviour).
export function orderBody(ref, cart, urls = WEB_URLS) {
  const v = (c) => ({ currency_code: "EUR", value: euro(c) });
  return {
    intent: "CAPTURE",
    purchase_units: [{
      custom_id: ref,
      description: "toffler.dev chibi tee run (limited edition)",
      amount: { currency_code: "EUR", value: euro(cart.total), breakdown: { item_total: v(cart.subtotal), shipping: v(cart.shipping) } },
      items: cart.items.map((i) => ({ name: `${DESIGNS[i.design]} - ${i.size}`, sku: `${i.design}-${i.size}`, unit_amount: v(PRICE_CENTS), quantity: String(i.qty), category: "PHYSICAL_GOODS" })),
    }],
    payment_source: { paypal: { experience_context: { shipping_preference: cart.country === PICKUP ? "NO_SHIPPING" : "GET_FROM_FILE", user_action: "PAY_NOW", brand_name: "toffler.dev", return_url: urls.return, cancel_url: urls.cancel } } },
  };
}

// Checks an APPROVED order against what we stored. Returns null if fine, else a reason string.
export function checkApproved(order, row) {
  const u = order?.purchase_units?.[0];
  if (!u) return "no_unit";
  if (order.status !== "APPROVED") return "not_approved";
  if (u.custom_id !== row.ref) return "ref_mismatch";
  if (u.amount?.currency_code !== "EUR" || u.amount?.value !== euro(row.total_cents)) return "amount_mismatch";
  if (row.country === PICKUP) return null;          // hand-delivered: the amount check above is the whole check
  const c = u.shipping?.address?.country_code;
  if (!c) return "no_address";
  if (c.toUpperCase() !== row.country) return "country_mismatch";
  return null;
}

export async function verifyWebhook(env, request, rawBody) {
  const h = (n) => request.headers.get(n);
  let event;
  try { event = JSON.parse(rawBody); } catch { return null; }
  if (!env.PAYPAL_WEBHOOK_ID || !h("paypal-transmission-sig")) return null;
  try {
    const token = await accessToken(env);
    const r = await pp(env, "/v1/notifications/verify-webhook-signature", {
      method: "POST", token,
      body: { auth_algo: h("paypal-auth-algo"), cert_url: h("paypal-cert-url"), transmission_id: h("paypal-transmission-id"),
              transmission_sig: h("paypal-transmission-sig"), transmission_time: h("paypal-transmission-time"),
              webhook_id: env.PAYPAL_WEBHOOK_ID, webhook_event: event },
    });
    return r.data?.verification_status === "SUCCESS" ? event : null;
  } catch { return null; }
}
