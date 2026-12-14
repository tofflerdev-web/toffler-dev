// Core2 POS endpoints: device-order / device-status / device-cancel / merch-return / shop-feed.
// Real SQLite for D1 (same wrapper as merch.test.js), fake PayPal. Run: node --test functions/_lib/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import * as M from "../merch.js";
import { CORE2_ASSETS } from "../core2-assets.js";
import { onRequestPost as devOrder } from "../../api/device-order.js";
import { onRequestGet as devStatus } from "../../api/device-status.js";
import { onRequestPost as devCancel } from "../../api/device-cancel.js";
import { onRequestPost as mReturn } from "../../api/merch-return.js";
import { onRequestPost as webOrder } from "../../api/merch-order.js";
import { onRequestGet as feed } from "../../api/shop-feed.js";

const TOKEN = "t".repeat(32);
function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../merch-schema.sql", import.meta.url), "utf8"));
  return { db, prepare(sql) { const st = db.prepare(sql); let args = []; const o = {
    bind(...a) { args = a; return o; },
    async run() { const r = st.run(...args); return { meta: { changes: Number(r.changes) } }; },
    async first() { return st.get(...args) ?? null; },
    async all() { return { results: st.all(...args) }; } }; return o; } };
}
const mkEnv = (extra = {}) => ({ MERCH_OPEN: "1", MERCH_DB: d1(), PAYPAL_CLIENT_ID: "cid", PAYPAL_CLIENT_SECRET: "sec", PAYPAL_ENV: "live", DEVICE_TOKEN: TOKEN, ...extra });
const cart = (qty = 1, country = "IT", design = "maid", size = "M") => ({ items: [{ design, size, qty }], country });
const post = (path, body, headers = {}) => new Request("https://toffler.dev" + path, { method: "POST", headers: { "CF-Connecting-IP": "9.9.9.9", ...headers }, body: JSON.stringify(body) });
const dev = { "X-Device-Token": TOKEN };
const get = (path, headers = {}) => new Request("https://toffler.dev" + path, { headers });

// fake PayPal (live host): the order stays PAYER_ACTION_REQUIRED until st.approved; shipping country of the buyer = st.country
function fakePayPal(st) {
  const real = globalThis.fetch;
  st.calls = []; st.country ??= "IT";
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), m = init.method || "GET"; st.calls.push(m + " " + u.replace("https://api-m.paypal.com", ""));
    const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (u.endsWith("/v1/oauth2/token")) return J({ access_token: "T" });
    if (u.endsWith("/v2/checkout/orders") && m === "POST") {
      st.created = JSON.parse(init.body);
      if (st.createFail) return J({ name: "UNPROCESSABLE_ENTITY", details: [{ issue: "X" }] }, 422);
      return J({ id: "PPDEV" + (st.n = (st.n || 0) + 1) + "XXXXXX", status: "PAYER_ACTION_REQUIRED", links: st.links ?? [{ rel: "self", href: "https://api-m.paypal.com/v2/x" }, { rel: "payer-action", href: "https://www.paypal.com/checkoutnow?token=PPDEV" + st.n + "XXXXXX" }] }, 200);
    }
    if (u.endsWith("/capture")) {
      const u0 = st.created.purchase_units[0];
      const amt = st.captureAmount ? { currency_code: "EUR", value: st.captureAmount } : u0.amount;
      return J({ payer: { email_address: "buyer@x.it" }, purchase_units: [{ shipping: st.noAddress ? undefined : { name: { full_name: "Friend Name" }, address: { country_code: st.country } }, payments: { captures: [{ id: "CAPDEV", status: st.capStatus || "COMPLETED", amount: amt }] } }] }, 201);
    }
    if (u.includes("/v2/checkout/orders/PPDEV")) {
      const u0 = st.created.purchase_units[0];
      return J({ status: st.approved ? "APPROVED" : "PAYER_ACTION_REQUIRED", purchase_units: [{ custom_id: u0.custom_id, amount: u0.amount, shipping: st.noAddress ? undefined : { address: { country_code: st.country } } }] });
    }
    throw new Error("unexpected " + m + " " + u);
  };
  return () => { globalThis.fetch = real; };
}
const order = async (env, c = cart(), headers = dev) => { const r = await devOrder({ request: post("/api/device-order", c, headers), env }); return [r.status, await r.json()]; };
const status = async (env, ref, q = "", headers = dev) => { const r = await devStatus({ request: get("/api/device-status?ref=" + ref + q, headers), env }); return [r.status, await r.json()]; };
const rowOf = (env, ref) => env.MERCH_DB.db.prepare("SELECT * FROM orders WHERE ref=?").get(ref);

test("orderBody: the web default is exactly what it was before the Core2 change (live path untouched)", () => {
  const c = M.validateCart(cart(2));
  const body = M.orderBody("REF-1", c);
  assert.deepEqual(body.payment_source.paypal.experience_context, {
    shipping_preference: "GET_FROM_FILE", user_action: "PAY_NOW", brand_name: "toffler.dev",
    return_url: "https://toffler.dev/merch/", cancel_url: "https://toffler.dev/merch/" });
  assert.equal(body.purchase_units[0].amount.value, "70.00");
  const dv = M.orderBody("REF-1", c, { return: "https://x/r", cancel: "https://x/c" });
  assert.equal(dv.payment_source.paypal.experience_context.return_url, "https://x/r");
  assert.deepEqual({ ...dv, payment_source: null }, { ...body, payment_source: null });   // only the two URLs differ
});

test("device-order: no / wrong / short token and an unset secret all fail closed and hold nothing", async () => {
  const off = fakePayPal({});
  try {
    for (const [env, h] of [[mkEnv(), {}], [mkEnv(), { "X-Device-Token": "wrong" }], [mkEnv({ DEVICE_TOKEN: undefined }), dev], [mkEnv({ DEVICE_TOKEN: "short" }), { "X-Device-Token": "short" }], [mkEnv({ DEVICE_TOKEN: "" }), { "X-Device-Token": "" }]]) {
      const [s, b] = await order(env, cart(), h);
      assert.deepEqual([s, b.error], [401, "unauthorized"]);
      assert.equal((await M.stock(env.MERCH_DB)).taken, 0);
    }
  } finally { off(); }
});

test("device-order: kill switch, bad cart, server prices; returns the PayPal payer-action link and the return URLs carry our ref", async () => {
  const st = {}, off = fakePayPal(st);
  try {
    const closed = mkEnv({ MERCH_OPEN: "0" });
    assert.equal((await order(closed))[0], 423);
    const env = mkEnv();
    assert.equal((await order(env, { items: [{ design: "nope", size: "M", qty: 1 }], country: "IT" }))[0], 400);
    const [s, b] = await order(env, { ...cart(2), price: 1, total: 1 });
    assert.equal(s, 200);
    assert.equal(b.total, 7000); assert.equal(b.shipping, 1000);
    assert.match(b.ref, /^[0-9a-f-]{36}$/);
    assert.equal(b.approveUrl, "https://www.paypal.com/checkoutnow?token=PPDEV1XXXXXX");
    const ctx = st.created.payment_source.paypal.experience_context;
    assert.equal(ctx.return_url, "https://toffler.dev/merch/pay-return?ref=" + b.ref);
    assert.equal(ctx.cancel_url, "https://toffler.dev/merch/pay-return?ref=" + b.ref + "&cancel=1");
    assert.equal(st.created.purchase_units[0].amount.value, "70.00");
    const row = rowOf(env, b.ref);
    assert.match(row.ip_hash, /^dev:[0-9a-f]{16}$/);      // device hold key, not the web IP hash
    assert.equal(row.status, "reserved");
    assert.equal(b.expiresAt, row.expires_at);
    assert.ok(b.ttlSec > 1100 && b.ttlSec <= 1200, "the Core2 has no wall clock: it needs seconds-to-live for its countdown, got " + b.ttlSec);
  } finally { off(); }
});

test("device-order: no approval link, a foreign host, or a PayPal failure releases the pieces at once", async () => {
  for (const st of [{ links: [{ rel: "self", href: "https://api-m.paypal.com/x" }] }, { links: [{ rel: "payer-action", href: "https://evil.example/paypal.com" }] },
                    { links: [{ rel: "payer-action", href: "http://www.paypal.com/checkoutnow?token=A" }] }, { createFail: true }]) {
    const off = fakePayPal(st), env = mkEnv();
    try {
      const [s, b] = await order(env, cart(3));
      assert.equal(s, 424); assert.equal(b.error, "paypal_unavailable");
      assert.equal((await M.stock(env.MERCH_DB)).taken, 0, JSON.stringify(st.links || st));
    } finally { off(); }
  }
});

test("device holds are separate from web holds: 3 web holds from one IP do not block the POS, and the POS has its own limit", async () => {
  const off = fakePayPal({}), env = mkEnv();
  try {
    for (let i = 0; i < 3; i++) {
      const r = await webOrder({ request: post("/api/merch-order", cart(), { Origin: "https://toffler.dev", "CF-Connecting-IP": "9.9.9.9" }), env });
      assert.equal(r.status, 200);
    }
    assert.equal((await order(env))[0], 200);                 // same IP, POS still works
    assert.equal((await order(env))[0], 200);
    assert.equal((await order(env))[0], 200);
    const [s, b] = await order(env);
    assert.deepEqual([s, b.error], [409, "too_many_holds"]);  // POS limit of 3 live holds
  } finally { off(); }
});

test("cap: the POS cannot take piece 36 and shares the one counter with the web", async () => {
  const off = fakePayPal({}), env = mkEnv();
  try {
    assert.equal((await order(env, cart(10)))[0], 200);
    assert.equal((await order(env, cart(10)))[0], 200);
    assert.equal((await order(env, cart(10)))[0], 200);
    const [s, b] = await order(env, cart(6));
    assert.deepEqual([s, b.error, b.remaining], [409, "not_enough_left", 5]);
  } finally { off(); }
});

test("device-status: needs the token, validates the ref, and exposes a state word only (no PII)", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const [, o] = await order(env);
    assert.equal((await status(env, o.ref, "", {}))[0], 401);
    assert.equal((await status(env, "not-a-uuid"))[0], 400);
    assert.deepEqual(await status(env, o.ref), [200, { state: "waiting" }]);
    assert.deepEqual(await status(env, "00000000-0000-4000-8000-000000000000"), [200, { state: "unknown" }]);
    env.MERCH_DB.db.prepare("UPDATE orders SET expires_at=1 WHERE ref=?").run(o.ref);
    assert.deepEqual(await status(env, o.ref), [200, { state: "expired" }]);
    st.approved = true; await status(env, o.ref, "&settle=1");
    const [, b] = await status(env, o.ref);
    assert.deepEqual(Object.keys(b), ["state"]);
    const all = JSON.stringify(await status(env, o.ref, "&settle=1"));
    for (const secret of ["buyer@x.it", "Friend Name", "CAPDEV", "PPDEV", "address"]) assert.ok(!all.includes(secret), secret);
  } finally { off(); }
});

test("settle: a NOT-yet-approved order is left alone (hold kept); an approved one is captured and counted once", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const [, o] = await order(env, cart(2));
    assert.deepEqual(await status(env, o.ref, "&settle=1"), [200, { state: "waiting" }]);
    assert.equal(rowOf(env, o.ref).status, "reserved");
    assert.ok(!st.calls.some((c) => c.endsWith("/capture")));
    st.approved = true;
    assert.deepEqual(await status(env, o.ref, "&settle=1"), [200, { state: "paid" }]);
    assert.deepEqual(await status(env, o.ref, "&settle=1"), [200, { state: "paid" }]);
    assert.equal(st.calls.filter((c) => c.endsWith("/capture")).length, 1);
    const r = rowOf(env, o.ref);
    assert.deepEqual([r.status, r.payer_email, r.capture_id], ["paid", "buyer@x.it", "CAPDEV"]);
    assert.equal((await M.stock(env.MERCH_DB)).sold, 2);
  } finally { off(); }
});

test("settle: the buyer's PayPal address country must match the one chosen; mismatch captures nothing and says why", async () => {
  const st = { country: "DE" }, off = fakePayPal(st), env = mkEnv();
  try {
    const [, o] = await order(env, cart(1, "IT"));
    st.approved = true;
    const [s, b] = await status(env, o.ref, "&settle=1");
    assert.deepEqual([s, b.state, b.why], [200, "expired", "country_mismatch"]);
    assert.ok(!st.calls.some((c) => c.endsWith("/capture")));
    assert.equal((await M.stock(env.MERCH_DB)).taken, 0);
  } finally { off(); }
});

test("settle: a lapsed hold whose order was approved is still captured if the pieces are free (money is the truth)", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const [, o] = await order(env);
    env.MERCH_DB.db.prepare("UPDATE orders SET expires_at=1 WHERE ref=?").run(o.ref);
    st.approved = true;
    assert.deepEqual(await status(env, o.ref, "&settle=1"), [200, { state: "paid" }]);
  } finally { off(); }
});

test("device-cancel: token or same-origin releases a reserved hold; nobody else; paid/capturing are never touched", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const c = (ref, h) => devCancel({ request: post("/api/device-cancel", { ref }, h), env });
    const [, a] = await order(env), [, b] = await order(env), [, p] = await order(env);
    assert.equal((await c(a.ref, {})).status, 403);                       // no token, no Origin
    assert.equal((await c(a.ref, { Origin: "https://evil.example" })).status, 403);
    assert.deepEqual(await (await c(a.ref, dev)).json(), { ok: true, released: true, state: "expired" });
    assert.deepEqual(await (await c(b.ref, { Origin: "https://toffler.dev" })).json(), { ok: true, released: true, state: "expired" });
    assert.deepEqual((await (await c(a.ref, dev)).json()).released, false);   // idempotent
    assert.equal((await c("garbage", dev)).status, 400);
    st.approved = true; await status(env, p.ref, "&settle=1");              // p is now paid
    assert.deepEqual(await (await c(p.ref, dev)).json(), { ok: true, released: false, state: "paid" });
    env.MERCH_DB.db.prepare("UPDATE orders SET status='capturing' WHERE ref=?").run(p.ref);
    assert.equal((await (await c(p.ref, dev)).json()).released, false);
    assert.equal(rowOf(env, p.ref).status, "capturing");
    assert.equal((await M.stock(env.MERCH_DB)).taken, 1);                   // a and b are free again
  } finally { off(); }
});

test("merch-return: same-origin only, settles by our ref, reports the state", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const [, o] = await order(env);
    const r = (h, ref = o.ref) => mReturn({ request: post("/api/merch-return", { ref }, h), env });
    assert.equal((await r({})).status, 403);
    assert.equal((await r({ Origin: "https://toffler.dev" }, "bad")).status, 400);
    assert.deepEqual(await (await r({ Origin: "https://toffler.dev" })).json(), { state: "waiting" });
    st.approved = true;
    assert.deepEqual(await (await r({ Origin: "https://toffler.dev" })).json(), { state: "paid" });
    assert.equal((await mReturn({ request: post("/api/merch-return", { ref: o.ref }, { Origin: "https://toffler.dev" }), env: mkEnv({ MERCH_OPEN: "0" }) })).status, 423);
  } finally { off(); }
});

test("shop-feed: public, derived from the shop's own rules, live stock, device JPEGs that match the files on disk, no secrets", async () => {
  const env = mkEnv();
  const r = await feed({ request: get("/api/shop-feed"), env });
  const f = await r.json();
  assert.equal(r.status, 200);
  assert.deepEqual([f.open, f.cap, f.remaining, f.priceCents, f.sizes], [true, 35, 35, 3000, ["S", "M", "L", "XL"]]);
  assert.deepEqual([f.shipping.IT.cents, f.shipping.EU.cents, f.shipping.WORLD.cents], [M.shippingCents("IT", 0), M.shippingCents("DE", 0), M.shippingCents("US", 0)]);
  assert.deepEqual([f.shipping.IT.freeFromCents, f.shipping.EU.freeFromCents, f.shipping.WORLD.freeFromCents], [10000, 20000, 25000]);
  for (const c of [...f.shipping.EU.countries, ...f.shipping.WORLD.countries, "IT"]) assert.notEqual(M.shippingCents(c, 0), null, c);
  assert.ok(!f.shipping.WORLD.countries.includes("IT") && !f.shipping.WORLD.countries.some((c) => M.EUROPE.includes(c)));
  assert.deepEqual(f.designs.map((d) => d.id), Object.keys(M.DESIGNS));
  for (const d of f.designs) {
    assert.equal(d.images.length, 2);
    for (const i of d.images) {
      assert.match(i.url, /^https:\/\/toffler\.dev\/merch\/core2\/img\/[a-z]+-(mock|print)\.jpg$/);
      const file = new URL("../../../merch/core2/img/" + i.url.split("/").pop(), import.meta.url);
      assert.ok(existsSync(file), i.url);
      const raw = readFileSync(file);
      assert.equal(createHash("sha256").update(raw).digest("hex"), i.sha256);
      assert.equal(raw.length, i.bytes);
      assert.deepEqual([raw[0], raw[1]], [0xff, 0xd8]);                     // JPEG...
      assert.ok(!raw.includes(Buffer.from([0xff, 0xc2])), "progressive JPEG (SOF2) is not decodable on the Core2");
    }
  }
  const txt = JSON.stringify(f);
  for (const s of ["cid", "sec", TOKEN, "clientId", "PAYPAL"]) assert.ok(!txt.includes(s), s);
  const closed = await (await feed({ request: get("/api/shop-feed"), env: mkEnv({ MERCH_OPEN: "0" }) })).json();
  assert.equal(closed.open, false);
  env.MERCH_DB.db.prepare("INSERT INTO orders (ref,status,qty,items,country,subtotal_cents,shipping_cents,total_cents,created_at,expires_at) VALUES ('s','paid',35,'[]','IT',0,0,0,1,1)").run();
  const sold = await (await feed({ request: get("/api/shop-feed"), env })).json();
  assert.deepEqual([sold.open, sold.soldOut, sold.remaining], [false, true, 0]);
});

test("drift guard: DESIGNS, the Core2 asset manifest and the PRODUCTS on the shop page are the same list", () => {
  const page = readFileSync(new URL("../../../merch/index.html", import.meta.url), "utf8");
  const ids = [...page.matchAll(/\{id:"([a-z]+)",name:/g)].map((m) => m[1]);
  assert.deepEqual(ids, Object.keys(M.DESIGNS));
  assert.deepEqual(Object.keys(CORE2_ASSETS), Object.keys(M.DESIGNS));
});

test("pay-return page: noindex, talks to our own endpoints only, tells the buyer plainly about the country mismatch", () => {
  const h = readFileSync(new URL("../../../merch/pay-return.html", import.meta.url), "utf8");
  assert.ok(!/name="referrer"/i.test(h), "a no-referrer policy makes browsers send Origin: null, which sameOrigin() refuses");
  assert.match(h, /name="robots" content="noindex, nofollow"/);
  assert.ok(h.includes("/api/merch-return") && h.includes("/api/device-cancel") && h.includes("country_mismatch"));
  assert.ok(!/paypal\.com|client-?id|secret|token/i.test(h.replace(/PayPal/g, "")), "no credentials or PayPal SDK in the page");
  const hd = readFileSync(new URL("../../../_headers", import.meta.url), "utf8");
  assert.match(hd, /\/merch\/pay-return\n\s+Cache-Control: no-store\n\s+X-Robots-Tag: noindex/);
});

test("device-status: a capturing order is 'confirming' (counted, not yet paid) and never reported as paid", async () => {
  const off = fakePayPal({}), env = mkEnv();
  try {
    const [, o] = await order(env);
    env.MERCH_DB.db.prepare("UPDATE orders SET status='capturing' WHERE ref=?").run(o.ref);
    assert.deepEqual(await status(env, o.ref), [200, { state: "confirming" }]);
    env.MERCH_DB.db.prepare("UPDATE orders SET status='refunded' WHERE ref=?").run(o.ref);
    assert.deepEqual(await status(env, o.ref), [200, { state: "refunded" }]);
  } finally { off(); }
});

test("capture: money is only counted when PayPal says COMPLETED for the EXACT amount (web and POS share this path)", async () => {
  for (const extra of [{ captureAmount: "1.00" }, { capStatus: "PENDING" }]) {
    const st = { ...extra }, off = fakePayPal(st), env = mkEnv();
    try {
      const [, o] = await order(env, cart(2));
      st.approved = true;
      const [s, b] = await status(env, o.ref, "&settle=1");
      assert.deepEqual([s, b.state], [200, "confirming"]);          // stays counted, waits for the webhook
      assert.equal(rowOf(env, o.ref).status, "capturing");
      assert.equal(rowOf(env, o.ref).capture_id, null);
      assert.notEqual(rowOf(env, o.ref).status, "paid");            // never marked paid
      assert.equal((await M.stock(env.MERCH_DB)).taken, 2);          // but the 2 pieces stay held until the webhook settles it
    } finally { off(); }
  }
});

test("web capture endpoint: cross-site and missing Origin are refused, kill switch is honoured", async () => {
  const { onRequestPost: webCapture } = await import("../../api/merch-capture.js");
  const env = mkEnv();
  const c = (h, e = env) => webCapture({ request: post("/api/merch-capture", { id: "PPDEV1XXXXXX" }, h), env: e });
  assert.equal((await c({})).status, 403);
  assert.equal((await c({ Origin: "https://evil.example" })).status, 403);
  assert.equal((await c({ Origin: "https://toffler.dev" }, mkEnv({ MERCH_OPEN: "0" }))).status, 423);
  assert.equal((await c({ Origin: "https://toffler.dev" })).status, 404);   // same-origin passes the gate: unknown order
});

// Holds the first two reads of the order-by-PayPal-id row until BOTH have read it, so both see 'reserved'
// before either claims: the exact interleave of the phone's return page and the device poll.
function gateOrderReads(env, n = 2) {
  const real = env.MERCH_DB.prepare.bind(env.MERCH_DB);
  let arrived = 0, release; const all = new Promise((r) => { release = r; });
  env.MERCH_DB.prepare = (sql) => {
    const o = real(sql);
    if (sql !== "SELECT * FROM orders WHERE paypal_order_id=?") return o;
    const first = o.first.bind(o);
    o.first = async () => { const row = await first(); if (arrived < n) { arrived++; if (arrived === n) release(); await all; } return row; };
    return o;
  };
}

test("RACE: the phone's return page and the device's settle poll hit the same approved order at once - neither may report 'expired' and the money is captured once", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const [, o] = await order(env, cart(2));
    st.approved = true;
    gateOrderReads(env, 2);
    const results = await Promise.all([
      status(env, o.ref, "&settle=1"),
      mReturn({ request: post("/api/merch-return", { ref: o.ref }, { Origin: "https://toffler.dev" }), env }).then(async (r) => [r.status, await r.json()]),
    ]);
    for (const [s, b] of results) { assert.equal(s, 200); assert.notEqual(b.state, "expired", JSON.stringify(results)); assert.notEqual(b.state, "unknown"); }
    assert.equal(st.calls.filter((c) => c.endsWith("/capture")).length, 1);
    assert.equal(rowOf(env, o.ref).status, "paid");
    assert.deepEqual(await status(env, o.ref), [200, { state: "paid" }]);
    assert.equal((await M.stock(env.MERCH_DB)).sold, 2);
  } finally { off(); }
});

// ---- in-person (pickup) sales: hand-delivered by the seller, so no shipping and no address from PayPal -----------
test("pickup: no shipping charged, PayPal asked for NO_SHIPPING, order stored with the XX marker, link returned", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const [s, b] = await order(env, { ...cart(2, "DE"), pickup: true });     // whatever country the client sends is ignored
    assert.equal(s, 200);
    assert.deepEqual([b.subtotal, b.shipping, b.total, b.pickup], [6000, 0, 6000, true]);
    assert.equal(st.created.payment_source.paypal.experience_context.shipping_preference, "NO_SHIPPING");
    assert.equal(st.created.purchase_units[0].amount.value, "60.00");
    assert.equal(st.created.purchase_units[0].amount.breakdown.shipping.value, "0.00");
    const row = rowOf(env, b.ref);
    assert.deepEqual([row.country, row.shipping_cents, row.total_cents], ["XX", 0, 6000]);
    assert.equal(b.approveUrl.startsWith("https://www.paypal.com/checkoutnow?token="), true);
    // the normal (shipped) order is unchanged
    const [, n] = await order(env, { ...cart(2, "IT"), pickup: false });
    assert.deepEqual([n.shipping, n.total, n.pickup], [1000, 7000, undefined]);
    assert.equal(st.created.payment_source.paypal.experience_context.shipping_preference, "GET_FROM_FILE");
  } finally { off(); }
});

test("pickup: captured with NO address from PayPal; the buyer's name/e-mail still come from the payer so the seller knows who to hand it to", async () => {
  const st = { noAddress: true }, off = fakePayPal(st), env = mkEnv();
  try {
    const [, o] = await order(env, { ...cart(1), pickup: true });
    st.approved = true;
    assert.deepEqual(await status(env, o.ref, "&settle=1"), [200, { state: "paid" }]);
    const r = rowOf(env, o.ref);
    assert.deepEqual([r.status, r.payer_email, r.total_cents], ["paid", "buyer@x.it", 3000]);
  } finally { off(); }
});

test("pickup: the amount is still checked exactly, and a shipped order still REQUIRES a matching address country", async () => {
  for (const [pick, extra, state, why] of [[true, { captureAmount: "1.00" }, "confirming"], [false, { noAddress: true }, "expired", "no_address"], [false, { country: "DE" }, "expired", "country_mismatch"]]) {
    const st = { ...extra }, off = fakePayPal(st), env = mkEnv();
    try {
      const [, o] = await order(env, { ...cart(1, "IT"), pickup: pick });
      st.approved = true;
      const [, b] = await status(env, o.ref, "&settle=1");
      assert.deepEqual([b.state, b.why], [state, why]);
      assert.notEqual(rowOf(env, o.ref).status, "paid");
    } finally { off(); }
  }
});

test("pickup: the web checkout can never create one (XX is not a served country), and pickup honours the 35 cap", async () => {
  const off = fakePayPal({}), env = mkEnv();
  try {
    const r = await webOrder({ request: post("/api/merch-order", { ...cart(1, "XX"), pickup: true }, { Origin: "https://toffler.dev" }), env });
    assert.deepEqual([r.status, (await r.json()).error], [400, "country_not_served"]);
    assert.equal(M.validateCart(cart(1, "XX")).ok, false);
    assert.equal((await order(env, { ...cart(10), pickup: true }))[0], 200);
    assert.equal((await order(env, { ...cart(10), pickup: true }))[0], 200);
    assert.equal((await order(env, { ...cart(10), pickup: true }))[0], 200);
    assert.deepEqual((await order(env, { ...cart(6), pickup: true })).slice(0, 1), [409]);
  } finally { off(); }
});

test("pickup: the client's country is irrelevant - missing or nonsense still works; without pickup a bad country is still refused", async () => {
  const off = fakePayPal({}), env = mkEnv();
  try {
    for (const c of [{ items: cart().items, pickup: true }, { ...cart(1, "ZZ"), pickup: true }, { ...cart(1, "RU"), pickup: true }]) {
      const [s, b] = await order(env, c);
      assert.deepEqual([s, b.shipping, b.pickup], [200, 0, true], JSON.stringify(c));
      await devCancel({ request: post("/api/device-cancel", { ref: b.ref }, dev), env });
    }
    assert.equal((await order(env, { items: cart().items }))[0], 400);
    assert.equal((await order(env, { ...cart(1, "ZZ") }))[0], 400);
    assert.equal((await order(env, { ...cart(1, "RU"), pickup: "yes" }))[0], 400);   // only boolean true counts
  } finally { off(); }
});

// ---- a device-chosen ref: a lost reply can never orphan a hold ------------------------------------------------------
const MYREF = "0f8fad5b-d9cb-469f-a165-70867728950e";
test("device-order: the device may choose the ref; it becomes the order ref, the PayPal custom_id and the idempotency key", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const [s, b] = await order(env, { ...cart(1), ref: MYREF });
    assert.deepEqual([s, b.ref], [200, MYREF]);
    assert.equal(st.created.purchase_units[0].custom_id, MYREF);
    assert.equal(rowOf(env, MYREF).status, "reserved");
    assert.equal(st.calls.length > 0, true);
    assert.equal((await order(env, cart(1)))[1].ref !== MYREF, true);          // without one the server still makes its own
    assert.deepEqual(await status(env, MYREF), [200, { state: "waiting" }]);
  } finally { off(); }
});

test("device-order: a ref that exists is refused (409) and the existing order is left exactly as it was", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    await order(env, { ...cart(2), ref: MYREF });
    const before = JSON.stringify(rowOf(env, MYREF));
    const [s, b] = await order(env, { ...cart(5, "DE"), ref: MYREF });
    assert.deepEqual([s, b.error], [409, "ref_in_use"]);
    assert.equal(JSON.stringify(rowOf(env, MYREF)), before);
    assert.equal((await M.stock(env.MERCH_DB)).taken, 2);
    // even a PAID order's ref can never be taken over
    env.MERCH_DB.db.prepare("UPDATE orders SET status='paid' WHERE ref=?").run(MYREF);
    assert.equal((await order(env, { ...cart(1), ref: MYREF }))[1].error, "ref_in_use");
    assert.equal(rowOf(env, MYREF).status, "paid");
  } finally { off(); }
});

test("device-order: two requests racing on the same fresh ref - one wins, the other gets 409, no 500, one hold", async () => {
  const off = fakePayPal({}), env = mkEnv();
  try {
    const [a, b] = await Promise.all([order(env, { ...cart(1), ref: MYREF }), order(env, { ...cart(1), ref: MYREF })]);
    assert.deepEqual([a[0], b[0]].sort(), [200, 409]);
    assert.equal((await M.stock(env.MERCH_DB)).taken, 1);
  } finally { off(); }
});

test("device-order: a malformed ref is refused with 400 and holds nothing", async () => {
  const off = fakePayPal({}), env = mkEnv();
  try {
    for (const ref of ["nope", MYREF.toUpperCase(), MYREF + "x", "", 5, null, {}, ["a"], "0f8fad5b-d9cb-469f-a165-70867728950e\n", "../../etc"]) {
      const [s, b] = await order(env, { ...cart(1), ref });
      assert.deepEqual([s, b.error], [400, "bad_ref"], JSON.stringify(ref));
    }
    assert.equal((await M.stock(env.MERCH_DB)).taken, 0);
  } finally { off(); }
});

test("a device that never got the reply can cancel by the ref it chose, and the pieces come back", async () => {
  const off = fakePayPal({}), env = mkEnv();
  try {
    await order(env, { ...cart(3), ref: MYREF });                              // pretend the reply was lost
    const r = await devCancel({ request: post("/api/device-cancel", { ref: MYREF }, dev), env });
    assert.deepEqual(await r.json(), { ok: true, released: true, state: "expired" });
    assert.equal((await M.stock(env.MERCH_DB)).taken, 0);
    const none = await devCancel({ request: post("/api/device-cancel", { ref: "11111111-d9cb-469f-a165-70867728950e" }, dev), env });
    assert.deepEqual(await none.json(), { ok: true, released: false, state: "unknown" });   // an order that never landed: 'unknown' = nothing was held
  } finally { off(); }
});

// ---- promo clips (TDV1) --------------------------------------------------------------------------------------------------
test("shop-feed lists the promo clips; every clip matches the file on disk and is a well-formed TDV1 container", async () => {
  const f = await (await feed({ request: get("/api/shop-feed"), env: mkEnv() })).json();
  assert.deepEqual(f.videos.map((v) => v.id), ["promo1", "promo2"]);
  for (const v of f.videos) {
    assert.match(v.url, /^https:\/\/toffler\.dev\/merch\/core2\/vid\/promo[0-9]\.tdv$/);
    const raw = readFileSync(new URL("../../../merch/core2/vid/" + v.url.split("/").pop(), import.meta.url));
    assert.equal(createHash("sha256").update(raw).digest("hex"), v.sha256);
    assert.equal(raw.length, v.bytes);
    assert.ok(v.bytes < 4 * 1024 * 1024, "a clip must fit the device's PSRAM buffer");
    assert.equal(raw.subarray(0, 4).toString(), "TDV1");
    const [w, h, fps, n] = [raw.readUInt16LE(4), raw.readUInt16LE(6), raw.readUInt16LE(8), raw.readUInt16LE(10)];
    const [rate, abytes] = [raw.readUInt32LE(12), raw.readUInt32LE(16)];
    assert.deepEqual([w, h, fps, n, rate], [v.w, v.h, v.fps, v.frames, v.rate]);
    assert.ok(w <= 320 && h <= 240 && fps <= 15 && n > 0 && n <= 450);
    let off = 20 + 4 * n, sum = 0;
    for (let i = 0; i < n; i++) sum += raw.readUInt32LE(20 + 4 * i);
    assert.equal(off + sum + abytes, raw.length, "header + frame table + frames + audio = the whole file");
    for (let i = 0, p = off; i < n; i++) { const sz = raw.readUInt32LE(20 + 4 * i); assert.deepEqual([raw[p], raw[p + 1]], [0xff, 0xd8]); assert.ok(!raw.subarray(p, p + Math.min(sz, 700)).includes(Buffer.from([0xff, 0xc2])), "progressive"); p += sz; }
    assert.equal(abytes % 2, 0, "audio is s16 mono");
    assert.ok(Math.abs(abytes / 2 / rate * 1000 - v.lengthMs) < 100, "audio length matches the picture length");
  }
});

test("the feed reply stays small enough for the Core2's 16 KB reply buffer", async () => {
  const r = await feed({ request: get("/api/shop-feed"), env: mkEnv() });
  assert.ok((await r.text()).length < 12000);
});

// ---- the web-only BIGFATTY offer must never reach the Core2 ---------------------------------------------------------------
test("the Core2 is full price: a BIGFATTY code sent to device-order is ignored, never recorded, and the price never moves", async () => {
  const st = {}, off = fakePayPal(st), env = mkEnv();
  try {
    const [s, b] = await order(env, { ...cart(2), code: "BIGFATTY", promo: "BIGFATTY", promoCode: "BIGFATTY", discount: 50, ref: MYREF });
    assert.equal(s, 200);
    assert.equal(b.subtotal, 6000, "2 tees at EUR 30.00, no discount");
    assert.equal(rowOf(env, MYREF).promo_code ?? null, null, "the code is not recorded on a Core2 order");
    assert.equal(b.total, b.subtotal + b.shipping, "the total is exactly list price + shipping");
    assert.equal(st.created.purchase_units[0].amount.value, M.euro(6000 + b.shipping), "PayPal is asked for list price + shipping, nothing off");
    const f = await (await feed({ request: get("/api/shop-feed"), env })).json();
    assert.equal(f.priceCents, 3000, "the Core2 feed price is the list price");
    assert.deepEqual(f.videos.map((v) => v.id), ["promo1", "promo2"], "the Core2 lists only its own two clips (the web's BIGFATTY video is not on the Core2)");
    assert.ok(!JSON.stringify(f).toLowerCase().includes("bigfatty"));
  } finally { off(); }
});
