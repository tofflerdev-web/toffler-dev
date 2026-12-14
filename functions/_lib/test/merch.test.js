import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import * as M from "../merch.js";
import { onRequestPost as order } from "../../api/merch-order.js";
import { onRequestPost as capture } from "../../api/merch-capture.js";
import { onRequestPost as webhook } from "../../api/merch-webhook.js";
import { onRequestGet as config } from "../../api/merch-config.js";
import { onRequestPost as codeCheck } from "../../api/merch-code.js";
import { onRequestGet as promoFeed } from "../../api/merch-promo-feed.js";

// ---- D1-shaped wrapper over node:sqlite (real SQL, real atomicity) -------------------------------
function d1(legacy = false) {
  const db = new DatabaseSync(":memory:");
  let schema = readFileSync(new URL("../merch-schema.sql", import.meta.url), "utf8");
  if (legacy) { assert.ok(schema.includes(",\n  promo_code       TEXT")); schema = schema.replace(",\n  promo_code       TEXT", ""); }   // the DB as it was before the migration
  db.exec(schema);
  return { db, prepare(sql) { const st = db.prepare(sql); let args = []; const o = {
    bind(...a) { args = a; return o; },
    async run() { const r = st.run(...args); return { meta: { changes: Number(r.changes) } }; },
    async first() { return st.get(...args) ?? null; },
    async all() { return { results: st.all(...args) }; } }; return o; } };
}
const cart = (qty, country = "IT", design = "maid", size = "M") => ({ items: [{ design, size, qty }], country });
const val = (b) => { const c = M.validateCart(b); assert.ok(c.ok, JSON.stringify(c)); return c; };
const mkEnv = (extra = {}) => ({ MERCH_OPEN: "1", MERCH_DB: d1(), PAYPAL_CLIENT_ID: "cid", PAYPAL_CLIENT_SECRET: "sec", PAYPAL_ENV: "sandbox", PAYPAL_WEBHOOK_ID: "WH1", ...extra });
const req = (path, body, headers = {}) => new Request("https://toffler.dev" + path, { method: "POST", headers: { Origin: "https://toffler.dev", "CF-Connecting-IP": "1.2.3.4", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

// ---- price + shipping ---------------------------------------------------------------------------
test("price and shipping rules", () => {
  for (const d of ["ricebowl", "maid", "cheer", "noodle", "logo"]) assert.equal(val(cart(1, "IT", d)).ok, true);
  assert.deepEqual([val(cart(1)).subtotal, val(cart(1)).shipping, val(cart(1)).total], [3000, 1000, 4000]);
  assert.equal(val(cart(3)).shipping, 1000);            // 90 < 100
  assert.equal(val(cart(4)).shipping, 0);               // 120 >= 100 Italy free
  assert.equal(val(cart(1, "DE")).shipping, 4900);
  assert.equal(val(cart(6, "FR")).shipping, 4900);      // 180 < 200
  assert.equal(val(cart(7, "FR")).shipping, 0);         // 210 >= 200 Europe free
  assert.equal(M.shippingCents("IT", 10000), 0);        // threshold is inclusive
  assert.equal(M.shippingCents("IT", 9999), 1000);
  assert.equal(M.shippingCents("US", 3000), 5900);       // worldwide
  assert.equal(M.shippingCents("US", 24999), 5900);
  assert.equal(M.shippingCents("JP", 25000), 0);         // rest-of-world free threshold inclusive
  assert.equal(M.shippingCents("KP", 3000), null);       // embargoed / unknown stay refused
  assert.equal(M.shippingCents("ZZ", 3000), null);
});
test("cart validation rejects tampering", () => {
  for (const b of [null, {}, { items: [], country: "IT" }, cart(0), cart(11), cart(1, "USA"), cart(1, "KP"),
    { items: [{ design: "x", size: "M", qty: 1 }], country: "IT" }, { items: [{ design: "maid", size: "XXL", qty: 1 }], country: "IT" },
    { items: [{ design: "maid", size: "M", qty: 1.5 }], country: "IT" }, { items: [{ design: "maid", size: "M", qty: "1" }], country: "IT" },
    { items: [{ design: "maid", size: "M", qty: 6 }, { design: "ricebowl", size: "S", qty: 6 }], country: "IT" }])
    assert.equal(M.validateCart(b).ok, false, JSON.stringify(b));
  assert.equal(M.validateCart({ items: [{ design: "maid", size: "M", qty: 1, price: 1 }], country: "it" }).total, 4000); // client price ignored, country uppercased
});

// ---- the 35 cap ---------------------------------------------------------------------------------
test("35 pieces total across designs and sizes, the 36th is refused", async () => {
  const db = d1(); let n = 0;
  const hold = (qty, design, size, ip) => M.reserve(db, "r" + ++n, val({ items: [{ design, size, qty }], country: "IT" }), ip);
  for (let i = 0; i < 7; i++) assert.ok((await hold(5, i % 2 ? "maid" : "ricebowl", ["S", "M", "L", "XL"][i % 4], "ip" + i)).ok); // 35
  const r = await hold(1, "maid", "S", "ipX");
  assert.deepEqual([r.ok, r.error, r.remaining], [false, "sold_out", 0]);
  assert.equal((await M.stock(db)).remaining, 0);
});
test("partial: asking for more than what is left is refused with the number left", async () => {
  const db = d1();
  for (let i = 0; i < 6; i++) await M.reserve(db, "a" + i, val(cart(5)), "ip" + i); // 30
  const r = await M.reserve(db, "b", val(cart(6)), "ipZ");
  assert.deepEqual([r.ok, r.error, r.remaining], [false, "not_enough_left", 5]);
  assert.ok((await M.reserve(db, "c", val(cart(5)), "ipZ")).ok);
});
test("race: concurrent reservations never exceed the cap", async () => {
  const db = d1();
  const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => M.reserve(db, "x" + i, val(cart(5)), "ip" + i)));
  assert.equal(rs.filter((r) => r.ok).length, 7);
  assert.equal((await M.stock(db)).taken, 35);
});
test("holds expire and free the pieces; paid pieces never expire", async () => {
  const db = d1(); const t0 = 1_000_000;
  await M.reserve(db, "h", val(cart(10)), "ip1", t0);
  assert.equal((await M.stock(db, t0 + 1000)).remaining, 25);
  assert.equal((await M.stock(db, t0 + 21 * 60_000)).remaining, 35);
  await db.prepare("UPDATE orders SET status='paid' WHERE ref='h'").run();
  assert.equal((await M.stock(db, t0 + 99 * 60_000)).remaining, 25);
});
test("one client cannot hoard more than 3 live holds", async () => {
  const db = d1();
  for (let i = 0; i < 3; i++) assert.ok((await M.reserve(db, "k" + i, val(cart(1)), "same")).ok);
  const r = await M.reserve(db, "k3", val(cart(1)), "same");
  assert.deepEqual([r.ok, r.error], [false, "too_many_holds"]);
  assert.ok((await M.reserve(db, "k4", val(cart(1)), "other")).ok);
});

// ---- PayPal flow with a fake PayPal --------------------------------------------------------------
function fakePayPal(state) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), m = init.method || "GET"; state.calls.push(m + " " + u.replace("https://api-m.sandbox.paypal.com", ""));
    const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (u.endsWith("/v1/oauth2/token")) return J({ access_token: "T" });
    if (u.endsWith("/v2/checkout/orders") && m === "POST") { state.created = JSON.parse(init.body); return J({ id: "PPORDER123", status: "CREATED" }, 201); }
    if (u.endsWith("/capture")) return state.captureResp ? J(state.captureResp.body, state.captureResp.status) : J({ purchase_units: [{ shipping: { name: { full_name: "Mario Rossi" }, address: { country_code: "IT" } }, payments: { captures: [{ id: "CAP1", status: "COMPLETED", amount: { currency_code: "EUR", value: state.amount } }] } }], payer: { email_address: "m@x.it" } });
    if (u.includes("/v2/checkout/orders/PPORDER123")) { const u0 = state.created.purchase_units[0]; return J({ status: "APPROVED", purchase_units: [{ custom_id: u0.custom_id, amount: state.tamper ? { currency_code: "EUR", value: "1.00" } : u0.amount, shipping: { address: { country_code: state.shipCountry || "IT" } } }] }); }
    if (u.endsWith("/verify-webhook-signature")) return J({ verification_status: state.sigOk ? "SUCCESS" : "FAILURE" });
    throw new Error("unexpected " + m + " " + u);
  };
  return () => { globalThis.fetch = real; };
}
async function placeOrder(env, c = cart(2)) { const r = await order({ request: req("/api/merch-order", c), env }); return [r.status, await r.json()]; }

test("order: hold + PayPal order built from server numbers (client price ignored)", async () => {
  const st = { calls: [] }, off = fakePayPal(st), env = mkEnv();
  try {
    const [s, b] = await placeOrder(env, { ...cart(2), price: 1, total: 1 });
    assert.equal(s, 200); assert.equal(b.id, "PPORDER123");
    const u = st.created.purchase_units[0];
    assert.equal(u.amount.value, "70.00"); assert.equal(u.amount.breakdown.shipping.value, "10.00"); assert.equal(u.items[0].quantity, "2");
    assert.equal(u.custom_id.length, 36);
    assert.equal((await M.stock(env.MERCH_DB)).remaining, 33);
  } finally { off(); }
});
test("order: kill switch, missing secret, cross-site and sold-out all refuse", async () => {
  const st = { calls: [] }, off = fakePayPal(st);
  try {
    assert.equal((await placeOrder(mkEnv({ MERCH_OPEN: "0" })))[0], 423);
    assert.equal((await placeOrder(mkEnv({ PAYPAL_CLIENT_SECRET: "" })))[0], 423);
    const env = mkEnv();
    assert.equal((await order({ request: req("/api/merch-order", cart(1), { Origin: "https://evil.example" }), env })).status, 403);
    assert.equal((await order({ request: new Request("https://toffler.dev/api/merch-order", { method: "POST", body: JSON.stringify(cart(1)) }), env })).status, 403);
    assert.equal(st.calls.length, 0, "no PayPal call before checks pass");
    for (let i = 0; i < 7; i++) await M.reserve(env.MERCH_DB, "f" + i, val(cart(5)), "z" + i);
    const [s, b] = await placeOrder(env, cart(1)); assert.deepEqual([s, b.error], [409, "sold_out"]);
  } finally { off(); }
});
test("order: PayPal failure releases the hold at once", async () => {
  const real = globalThis.fetch; globalThis.fetch = async () => new Response("{}", { status: 500 });
  try { const env = mkEnv(); const [s] = await placeOrder(env); assert.equal(s, 424); assert.equal((await M.stock(env.MERCH_DB)).remaining, 35); }
  finally { globalThis.fetch = real; }
});
test("order: PayPal login failure reports a safe reason, releases the hold, trims the secret", async () => {
  const seen = []; const real = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => { seen.push(init.headers?.Authorization); return new Response(JSON.stringify({ error: "invalid_client", secret: "LEAK-ME" }), { status: 401 }); };
  try {
    const env = mkEnv({ PAYPAL_CLIENT_SECRET: "sek\n" });
    const r = await order({ request: req("/api/merch-order", cart(1)), env }); const b = await r.json();
    assert.equal(r.status, 424); assert.equal(b.error, "paypal_unavailable");
    assert.match(b.reason, /paypal_auth_401 invalid_client/); assert.ok(!JSON.stringify(b).includes("LEAK-ME"));
    assert.equal(seen[0], "Basic " + btoa(env.PAYPAL_CLIENT_ID + ":sek"));   // newline trimmed
    assert.equal((await M.stock(env.MERCH_DB)).remaining, 35);
  } finally { globalThis.fetch = real; }
});
test("order: PayPal answering 200 PAYER_ACTION_REQUIRED (payment_source orders) is a created order", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => String(u).endsWith("/oauth2/token")
    ? new Response(JSON.stringify({ access_token: "T" }), { status: 200 })
    : new Response(JSON.stringify({ id: "PP200", status: "PAYER_ACTION_REQUIRED" }), { status: 200 });
  try { const env = mkEnv(); const r = await order({ request: req("/api/merch-order", cart(1)), env }); const b = await r.json(); assert.equal(r.status, 200); assert.equal(b.id, "PP200"); assert.equal((await M.stock(env.MERCH_DB)).remaining, 34); }
  finally { globalThis.fetch = real; }
});
test("order: PayPal create rejection reports the PayPal issue code", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => String(u).endsWith("/token") || String(u).endsWith("/oauth2/token")
    ? new Response(JSON.stringify({ access_token: "T" }), { status: 200 })
    : new Response(JSON.stringify({ name: "UNPROCESSABLE_ENTITY", details: [{ issue: "ITEM_TOTAL_MISMATCH", description: "x" }] }), { status: 422 });
  try { const env = mkEnv(); const r = await order({ request: req("/api/merch-order", cart(1)), env }); const b = await r.json(); assert.equal(r.status, 424); assert.match(b.reason, /paypal_create_422 ITEM_TOTAL_MISMATCH/); }
  finally { globalThis.fetch = real; }
});
test("capture: happy path counts the sale once; repeat is idempotent", async () => {
  const st = { calls: [], amount: "70.00" }, off = fakePayPal(st), env = mkEnv();
  try {
    await placeOrder(env);
    const r = await capture({ request: req("/api/merch-capture", { id: "PPORDER123" }), env });
    assert.deepEqual([r.status, (await r.json()).ok], [200, true]);
    const row = await M.getByPaypalId(env.MERCH_DB, "PPORDER123");
    assert.deepEqual([row.status, row.payer_email, row.capture_id], ["paid", "m@x.it", "CAP1"]);
    assert.equal(JSON.parse(row.ship_json).name, "Mario Rossi");
    const again = await capture({ request: req("/api/merch-capture", { id: "PPORDER123" }), env });
    assert.equal((await again.json()).already, true);
    assert.equal(st.calls.filter((c) => c.endsWith("/capture")).length, 1);
    assert.equal((await M.stock(env.MERCH_DB)).sold, 2);
  } finally { off(); }
});
test("capture: refuses (and releases) when amount or address country do not match", async () => {
  for (const flag of [{ tamper: true }, { shipCountry: "US" }]) {
    const st = { calls: [], amount: "70.00", ...flag }, off = fakePayPal(st), env = mkEnv();
    try {
      await placeOrder(env);
      const r = await capture({ request: req("/api/merch-capture", { id: "PPORDER123" }), env });
      assert.equal(r.status, 422);
      assert.equal(st.calls.filter((c) => c.endsWith("/capture")).length, 0, "never captured");
      assert.equal((await M.stock(env.MERCH_DB)).remaining, 35);
    } finally { off(); }
  }
});
test("capture: a lapsed hold is refused if the pieces were taken meanwhile, honoured if still free", async () => {
  const st = { calls: [], amount: "70.00" }, off = fakePayPal(st);
  try {
    let env = mkEnv(); await placeOrder(env);
    await env.MERCH_DB.prepare("UPDATE orders SET expires_at=1").run();               // hold lapsed, pieces still free
    assert.equal((await capture({ request: req("/api/merch-capture", { id: "PPORDER123" }), env })).status, 200);
    env = mkEnv(); await placeOrder(env);
    await env.MERCH_DB.prepare("UPDATE orders SET expires_at=1").run();
    for (let i = 0; i < 7; i++) await M.reserve(env.MERCH_DB, "q" + i, val(cart(5)), "y" + i); // others took all 35
    const r = await capture({ request: req("/api/merch-capture", { id: "PPORDER123" }), env });
    assert.equal(r.status, 410);
    assert.equal(st.calls.filter((c) => c.endsWith("/capture")).length, 1, "only the first test captured");
  } finally { off(); }
});
test("capture: declined card keeps the hold so the buyer can retry; unknown id is 404", async () => {
  const st = { calls: [], amount: "70.00", captureResp: { status: 422, body: { details: [{ issue: "INSTRUMENT_DECLINED" }] } } }, off = fakePayPal(st), env = mkEnv();
  try {
    await placeOrder(env);
    const r = await capture({ request: req("/api/merch-capture", { id: "PPORDER123" }), env });
    assert.deepEqual([r.status, (await r.json()).retry], [422, true]);
    assert.equal((await M.getByPaypalId(env.MERCH_DB, "PPORDER123")).status, "reserved");
    assert.equal((await capture({ request: req("/api/merch-capture", { id: "NOPE12345" }), env })).status, 404);
    assert.equal((await capture({ request: req("/api/merch-capture", { id: "../x" }), env })).status, 400);
  } finally { off(); }
});

// ---- webhook ------------------------------------------------------------------------------------
const hook = (type, resource) => ({ headers: { "paypal-transmission-sig": "s", "paypal-auth-algo": "a", "paypal-cert-url": "c", "paypal-transmission-id": "i", "paypal-transmission-time": "t" }, body: JSON.stringify({ event_type: type, resource }) });
test("webhook: unsigned or badly signed is rejected and changes nothing", async () => {
  const st = { calls: [], amount: "70.00", sigOk: false }, off = fakePayPal(st), env = mkEnv();
  try {
    await placeOrder(env);
    const h = hook("PAYMENT.CAPTURE.COMPLETED", { id: "C", amount: { currency_code: "EUR", value: "70.00" }, supplementary_data: { related_ids: { order_id: "PPORDER123" } } });
    assert.equal((await webhook({ request: req("/api/merch-webhook", h.body, h.headers), env })).status, 400);
    assert.equal((await webhook({ request: req("/api/merch-webhook", h.body), env })).status, 400); // no signature headers at all
    assert.equal((await M.getByPaypalId(env.MERCH_DB, "PPORDER123")).status, "reserved");
  } finally { off(); }
});
test("webhook: COMPLETED settles, REFUNDED frees the pieces, wrong amount ignored", async () => {
  const st = { calls: [], amount: "70.00", sigOk: true }, off = fakePayPal(st), env = mkEnv();
  try {
    await placeOrder(env);
    const send = (type, res) => { const h = hook(type, res); return webhook({ request: req("/api/merch-webhook", h.body, h.headers), env }); };
    const rel = { supplementary_data: { related_ids: { order_id: "PPORDER123" } } };
    await send("PAYMENT.CAPTURE.COMPLETED", { id: "C", amount: { currency_code: "EUR", value: "1.00" }, ...rel });
    assert.equal((await M.getByPaypalId(env.MERCH_DB, "PPORDER123")).status, "reserved");
    await send("PAYMENT.CAPTURE.COMPLETED", { id: "C", amount: { currency_code: "EUR", value: "70.00" }, ...rel });
    assert.equal((await M.getByPaypalId(env.MERCH_DB, "PPORDER123")).status, "paid");
    assert.equal((await M.stock(env.MERCH_DB)).sold, 2);
    await send("PAYMENT.CAPTURE.REFUNDED", { id: "C", ...rel });
    assert.equal((await M.stock(env.MERCH_DB)).remaining, 35);
    await send("PAYMENT.CAPTURE.COMPLETED", { id: "C", amount: { currency_code: "EUR", value: "70.00" }, ...rel });
    assert.equal((await M.getByPaypalId(env.MERCH_DB, "PPORDER123")).status, "refunded", "a refund is never un-refunded");
  } finally { off(); }
});

// ---- public status ------------------------------------------------------------------------------
test("config: closed unless opened, exposes only counts, never the secret", async () => {
  const env = mkEnv();
  let b = await (await config({ env })).json();
  assert.deepEqual([b.open, b.remaining, b.clientId, b.env], [true, 35, "cid", "sandbox"]);
  assert.ok(!JSON.stringify(b).includes("sec"));
  b = await (await config({ env: { ...env, MERCH_OPEN: "0" } })).json();
  assert.deepEqual([b.open, b.clientId], [false, null]);
  for (let i = 0; i < 7; i++) await M.reserve(env.MERCH_DB, "s" + i, val(cart(5)), "p" + i);
  b = await (await config({ env })).json();
  assert.deepEqual([b.open, b.soldOut], [false, true]);
});

// ---- BIGFATTY promo code -------------------------------------------------------------------------
import { createHash } from "node:crypto";
const FEED_TOKEN = "t".repeat(40);
const FEED_SHA = createHash("sha256").update(FEED_TOKEN).digest("hex");   // what Pages stores: never the token itself
const feedReq = (auth) => new Request("https://toffler.dev/api/merch-promo-feed", { headers: auth ? { Authorization: auth } : {} });
test("promo: rules (case-insensitive, strict letters, expires 31 Dec 2027 23:59 CET)", () => {
  for (const ok of [undefined, null, ""]) assert.deepEqual(M.promoCheck(ok), { ok: true, code: null });
  for (const ok of ["BIGFATTY", "bigfatty", " BiGfAtTy "]) assert.deepEqual(M.promoCheck(ok), { ok: true, code: "BIGFATTY" });
  for (const bad of ["BIGFATTY2", "BIG FATTY", "bıgfatty", "ＢＩＧＦＡＴＴＹ", "X".repeat(41), 5, {}, ["BIGFATTY"], "'; DROP TABLE orders;--"])
    assert.deepEqual(M.promoCheck(bad), { ok: false, error: "bad_code" }, String(bad));
  assert.equal(M.promoCheck("BIGFATTY", Date.UTC(2027, 11, 31, 22, 59, 59, 999)).ok, true);       // 23:59:59 CET
  assert.deepEqual(M.promoCheck("BIGFATTY", Date.UTC(2027, 11, 31, 23, 0, 0)), { ok: false, error: "code_expired" }); // 00:00 CET 1 Jan
  assert.equal(M.promoCheck("BIGFATTY", Date.UTC(2026, 11, 14)).ok, true);
});
test("promo: an order with the code is recorded; the tee price does NOT change", async () => {
  const st = { calls: [] }, off = fakePayPal(st), env = mkEnv();
  try {
    const [s, b] = await placeOrder(env, { ...cart(2), code: "bigfatty" });
    assert.deepEqual([s, b.id], [200, "PPORDER123"]);
    assert.equal(st.created.purchase_units[0].amount.value, "70.00");
    assert.equal((await M.getByPaypalId(env.MERCH_DB, "PPORDER123")).promo_code, "BIGFATTY");
  } finally { off(); }
});
test("promo: a bad or expired code is refused BEFORE any hold or PayPal call; no code = normal checkout", async () => {
  const st = { calls: [] }, off = fakePayPal(st), env = mkEnv();
  try {
    const [s, b] = await placeOrder(env, { ...cart(1), code: "NOPE" });
    assert.deepEqual([s, b.error], [400, "bad_code"]);
    assert.equal(st.calls.length, 0); assert.equal((await M.stock(env.MERCH_DB)).remaining, 35);
    const [s2] = await placeOrder(env, { ...cart(1), code: "" });
    assert.equal(s2, 200); assert.equal((await M.getByPaypalId(env.MERCH_DB, "PPORDER123")).promo_code, null);
  } finally { off(); }
});
test("promo: checkout WITHOUT a code still works on a database that has no promo_code column yet", async () => {
  const st = { calls: [] }, off = fakePayPal(st), env = mkEnv({ MERCH_DB: d1(true) });
  try { assert.equal((await placeOrder(env, cart(2)))[0], 200); } finally { off(); }
});
test("promo: /api/merch-code answers valid / invalid / cross-site / empty", async () => {
  const call = (body, h) => codeCheck({ request: req("/api/merch-code", body, h) });
  let r = await call({ code: "bigfatty" }); assert.deepEqual([r.status, (await r.json()).ok], [200, true]);
  r = await call({ code: "nope" }); assert.deepEqual([r.status, (await r.json()).error], [400, "bad_code"]);
  r = await call({ code: "  " }); assert.equal(r.status, 400);
  r = await call("not json"); assert.equal(r.status, 400);
  r = await call({ code: "bigfatty" }, { Origin: "https://evil.example" }); assert.equal(r.status, 403);
});
test("promo feed: closed without a token, 401 on a wrong/missing one, only PAID orders with a code on the right one", async () => {
  const st = { calls: [], amount: "70.00" }, off = fakePayPal(st), env = mkEnv({ MERCH_FEED_TOKEN_SHA256: FEED_SHA });
  try {
    await placeOrder(env, { ...cart(2), code: "BIGFATTY" });
    await capture({ request: req("/api/merch-capture", { id: "PPORDER123" }), env });
    const db = env.MERCH_DB.db, ins = (ref, status, code) => db.prepare("INSERT INTO orders (ref,status,qty,items,country,subtotal_cents,shipping_cents,total_cents,created_at,expires_at,promo_code,paid_at) VALUES (?,?,1,'[]','IT',3000,1000,4000,1,2,?,5)").run(ref, status, code);
    ins("paid-nocode", "paid", null); ins("reserved-code", "reserved", "BIGFATTY"); ins("refunded-code", "refunded", "BIGFATTY");
    assert.equal((await promoFeed({ request: feedReq("Bearer " + FEED_TOKEN), env: mkEnv() })).status, 503);          // not configured
    for (const bad of ["", "short", "a".repeat(63), "A".repeat(64), "g".repeat(64), FEED_TOKEN]) assert.equal((await promoFeed({ request: feedReq("Bearer " + FEED_TOKEN), env: mkEnv({ MERCH_FEED_TOKEN_SHA256: bad }) })).status, 503, "a malformed hash (or the plaintext token) must keep the feed closed: " + bad.slice(0, 8));
    assert.equal((await promoFeed({ request: feedReq("Bearer " + FEED_TOKEN), env: mkEnv({ MERCH_FEED_TOKEN: FEED_TOKEN }) })).status, 503, "the old plaintext variable no longer opens the feed");
    for (const bad of [null, "Bearer " + "x".repeat(40), "Bearer " + FEED_TOKEN + "x", FEED_TOKEN, "bearer " + FEED_TOKEN, "Bearer "])
      assert.equal((await promoFeed({ request: feedReq(bad), env })).status, 401, String(bad));
    const r = await promoFeed({ request: feedReq("Bearer " + FEED_TOKEN), env });
    assert.equal(r.status, 200); assert.equal(r.headers.get("Cache-Control"), "no-store");
    const b = await r.json();
    assert.equal(b.orders.length, 1);
    const o = b.orders[0];
    assert.deepEqual([o.code, o.total, o.qty, o.email, o.paypalOrderId, o.captureId], ["BIGFATTY", "70.00", 2, "m@x.it", "PPORDER123", "CAP1"]);
    assert.equal(o.ship.name, "Mario Rossi");
  } finally { off(); }
});
test("promo: a code order on a database that is not migrated yet fails cleanly: no row, no held pieces, no PayPal order", async () => {
  const st = { calls: [] }, off = fakePayPal(st), env = mkEnv({ MERCH_DB: d1(true) });
  try {
    let status = null; try { status = (await placeOrder(env, { ...cart(2), code: "BIGFATTY" }))[0]; } catch { status = "threw"; }
    assert.notEqual(status, 200);
    assert.equal((await M.stock(env.MERCH_DB)).remaining, 35);
    assert.equal(st.calls.length, 0);
    assert.equal((await placeOrder(env, cart(2)))[0], 200);        // and the same DB still takes normal orders
  } finally { off(); }
});
test("promo feed: compares the WHOLE hash, and a missing token never matches even a hash of the empty string", async () => {
  const flip = (h, i) => h.slice(0, i) + (h[i] === "0" ? "1" : "0") + h.slice(i + 1);
  for (const i of [0, 1, 31, 62, 63]) {
    const env = mkEnv({ MERCH_FEED_TOKEN_SHA256: flip(FEED_SHA, i) });
    assert.equal((await promoFeed({ request: feedReq("Bearer " + FEED_TOKEN), env })).status, 401, "hash differing at char " + i);
  }
  const emptyHash = createHash("sha256").update("").digest("hex");
  const env = mkEnv({ MERCH_FEED_TOKEN_SHA256: emptyHash });
  assert.equal((await promoFeed({ request: feedReq(null), env })).status, 401);
  assert.equal((await promoFeed({ request: feedReq("Bearer "), env })).status, 401);
});
