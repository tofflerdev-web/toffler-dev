import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import * as W from "../withdraw.js";
import { onRequestPost as post } from "../../api/merch-withdraw.js";
import { onRequestGet as feed } from "../../api/merch-withdraw-feed.js";

const sql = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
function d1(schema = sql("merch-schema.sql")) {
  const db = new DatabaseSync(":memory:"); db.exec(schema);
  return { db, prepare(q) { const st = db.prepare(q); let a = []; const o = { bind(...x) { a = x; return o; },
    async run() { return { meta: { changes: Number(st.run(...a).changes) } }; }, async first() { return st.get(...a) ?? null; }, async all() { return { results: st.all(...a) }; } }; return o; } };
}
const TOKEN = "t".repeat(40), HASH = createHash("sha256").update(TOKEN).digest("hex");
const mk = (x = {}) => ({ MERCH_DB: d1(), RESEND_API_KEY: "re_x", MERCH_FEED_TOKEN_SHA256: HASH, ...x });   // no MERCH_OPEN, no PayPal keys on purpose
const good = (x = {}) => ({ key: randomUUID(), name: "Anna Rossi", email: "anna@example.com", lang: "it", ...x });
const call = async (env, body, ip = "1.1.1.1", h = {}) => { const r = await post({ env, request: new Request("https://toffler.dev/api/merch-withdraw", { method: "POST", headers: { Origin: "https://toffler.dev", "CF-Connecting-IP": ip, ...h }, body: typeof body === "string" ? body : JSON.stringify(body) }) }); return { status: r.status, b: await r.json() }; };
const get = async (env, after = 0, token = TOKEN) => { const r = await feed({ env, request: new Request("https://toffler.dev/api/merch-withdraw-feed?after=" + after, { headers: { Authorization: "Bearer " + token } }) }); return { status: r.status, b: await r.json() }; };
const rows = (env) => env.MERCH_DB.db.prepare("SELECT * FROM withdrawals ORDER BY seq").all();
const age = (env, ms = 200_000) => env.MERCH_DB.db.prepare("UPDATE withdrawals SET created_at=created_at-?").run(ms);
async function mail(fn, reply = () => new Response('{"id":"1"}', { status: 200 })) {
  const real = globalThis.fetch, sent = []; const err = console.error; console.error = () => {};
  globalThis.fetch = async (u, o) => { sent.push({ u: String(u), h: o.headers, b: JSON.parse(o.body) }); return reply(sent.length); };
  try { await fn(sent); } finally { globalThis.fetch = real; console.error = err; }
  return sent;
}

test("a request is saved and receipted with the shop closed and without PayPal keys", () => mail(async (sent) => {
  const env = mk(), r = await call(env, good({ paypal: " 8ab-12 ", designs: ["maid"] }));
  assert.equal(r.status, 200); assert.deepEqual([r.b.ok, r.b.receipt], [true, "sent"]);
  const [row] = rows(env); assert.deepEqual([row.name, row.email, row.paypal_ref, row.designs, row.receipt_status], ["Anna Rossi", "anna@example.com", "8AB-12", '["maid"]', "sent"]);
  assert.equal(sent.length, 1); const m = sent[0];
  assert.equal(m.u, "https://api.resend.com/emails"); assert.deepEqual([m.b.to, m.b.bcc, m.b.reply_to], [["anna@example.com"], [W.CONTACT], W.CONTACT]);
  assert.equal(m.b.html, undefined); assert.equal(m.b.text, r.b.text); assert.ok(!m.b.subject.includes("Anna"));
  for (const s of ["Recedo dal contratto", "Anna Rossi", "anna@example.com", "Maid Tee #2", row.id, new Date(row.created_at).toISOString()]) assert.ok(m.b.text.includes(s), s);
}));
test("English receipt, whole order when nothing is chosen", () => mail(async (sent) => {
  await call(mk(), good({ lang: "en" })); assert.match(sent[0].b.text, /I withdraw from the purchase contract/); assert.match(sent[0].b.text, /the whole order/);
}));
test("email trouble never loses the request and never claims it was sent", async () => {
  for (const [env, reply, n] of [[mk({ RESEND_API_KEY: "" }), undefined, 0], [mk(), () => new Response("{}", { status: 500 }), 2], [mk(), () => { throw new Error("down"); }, 2], [mk(), () => new Response("{}", { status: 403 }), 1]]) {
    const sent = await mail(async () => { const r = await call(env, good()); assert.deepEqual([r.status, r.b.ok, r.b.receipt], [200, true, "delayed"]); assert.ok(r.b.text.length > 100); }, reply);
    assert.equal(sent.length, n); assert.equal(rows(env)[0].receipt_status, "failed");
    assert.equal(new Set(sent.map((s) => s.h["Idempotency-Key"])).size, n ? 1 : 0);
  }
});
test("double submit is one request and one email, also in parallel", () => mail(async (sent) => {
  const env = mk(), g = good(); await Promise.all([call(env, g), call(env, g), call(env, g)]); await call(env, g);
  assert.equal(rows(env).length, 1); assert.equal(sent.length, 1);
}));
test("a row that was already claimed is never mailed again, and the limits are the agreed ones", () => mail(async (sent) => {
  const env = mk(); await call(env, good()); const stale = { ...rows(env)[0], receipt_status: "new" };
  assert.equal(await W.sendReceipt(env, stale), "sent"); assert.equal(sent.length, 1);
  assert.deepEqual([W.MAX_PER_IP_DAY, W.MAX_MAIL_PER_ADDRESS_DAY, W.MAX_MAIL_PER_IP_DAY, W.MAX_MAIL_PER_DAY], [20, 2, 5, 20]);
}));
test("one connection cannot use up the day's receipts, also from one IPv6 network", () => mail(async (sent) => {
  const env = mk(); let ok = 0;
  for (let i = 0; i < 30; i++) ok += (await call(env, good({ email: `v${i}@example.com` }), "2001:db8:0:7::" + (i + 1).toString(16))).b.ok === true;
  assert.equal(ok, W.MAX_PER_IP_DAY); assert.equal(sent.length, W.MAX_MAIL_PER_IP_DAY);
  assert.equal((await call(env, good(), "8.8.4.4")).b.receipt, "sent");
  assert.equal(W.netOf("1.2.3.4"), "1.2.3.4"); assert.equal(W.netOf("2001:0db8::1"), W.netOf("2001:db8:0:0:9:9:9:9")); assert.notEqual(W.netOf("2001:db8:0:1::1"), W.netOf("2001:db8:0:2::1"));
}));
test("somebody else's key does not return their receipt", () => mail(async () => {
  const env = mk(), g = good(); await call(env, g); const r = await call(env, { ...g, email: "x@example.com", name: "Eve" });
  assert.notEqual(r.b.ok, true); assert.ok(!JSON.stringify(r.b).includes("Anna"));
}));
test("mail limits hold the email, never the request", () => mail(async (sent) => {
  const env = mk(); for (let i = 0; i < 5; i++) assert.equal((await call(env, good({ email: i % 2 ? "ANNA@example.com" : "anna@example.com" }), "2.2.2." + i)).b.ok, true);
  assert.equal(sent.length, W.MAX_MAIL_PER_ADDRESS_DAY); assert.equal(rows(env).filter((r) => r.receipt_status === "held").length, 3);
  for (let i = 0; i < 30; i++) assert.equal((await call(env, good({ email: `u${i}@example.com` }), "3.3.3." + i)).b.ok, true);
  assert.equal(sent.length, W.MAX_MAIL_PER_DAY); assert.equal(rows(env).length, 35);
}));
test("one connection cannot flood; the limit ends after a day", () => mail(async () => {
  const env = mk(); for (let i = 0; i < W.MAX_PER_IP_DAY; i++) await call(env, good({ email: `f${i}@example.com` }));
  const r = await call(env, good()); assert.deepEqual([r.status, r.b.error], [429, "too_many"]); assert.equal((await call(env, good(), "9.9.9.9")).status, 200);
  age(env, 86_400_001); assert.equal((await call(env, good())).status, 200);
}));
test("names: every script is kept, links and invisible characters are not", () => {
  for (const n of ["José Ñandú", "Zoë O’Brien-Smith", "山田 太郎", "محمد علي", "Łukasz Żółć"]) assert.equal(W.cleanName(n), n.normalize("NFC"));
  const c = W.cleanName("Win http://evil.com www.bad.it\r\nBcc: a@b.it \u202Egnp <a href=x>"); assert.doesNotMatch(c, /:|\/|@|<|\.\S|[\u202e\r\n]/);
  assert.equal(W.cleanName("J.R. Smith"), "J. R. Smith");
});
test("bad input is refused with the field, and nothing is stored", () => mail(async (sent) => {
  const env = mk();
  for (const [x, e] of [[{ name: "" }, "bad_name"], [{ name: "123" }, "bad_name"], [{ name: "x".repeat(101) }, "bad_name"], [{ email: "a@b" }, "bad_email"], [{ email: "a@b.it, c@d.it" }, "bad_email"], [{ email: "a@b.it\nBcc: c@d.it" }, "bad_email"], [{ email: ["a@b.it"] }, "bad_email"], [{ designs: ["__proto__"] }, "bad_designs"], [{ designs: "maid" }, "bad_designs"], [{ key: "1" }, "bad_request"]])
    assert.deepEqual([(await call(env, good(x))).b.error], [e], JSON.stringify(x));
  assert.equal((await call(env, "{")).status, 400); assert.equal((await call(env, good({ paypal: "x".repeat(3000) }))).status, 413);
  assert.equal((await call(env, good(), "1.1.1.1", { Origin: "https://evil.example" })).status, 403);
  assert.equal(rows(env).length + sent.length, 0);
}));
test("missing table or database says not registered", () => mail(async (sent) => {
  for (const env of [mk({ MERCH_DB: undefined }), mk({ MERCH_DB: d1("CREATE TABLE x(a)") })]) { const r = await call(env, good()); assert.deepEqual([r.status, r.b.ok], [503, undefined]); }
  assert.equal(sent.length, 0);
}));
test("orders are never touched and the browser never learns about a match", () => mail(async () => {
  const env = mk(); const ins = env.MERCH_DB.db.prepare("INSERT INTO orders (ref,paypal_order_id,status,qty,items,country,subtotal_cents,shipping_cents,total_cents,created_at,expires_at,capture_id,payer_email,paid_at) VALUES (?,?,'paid',1,'[{\"design\":\"maid\",\"size\":\"M\",\"qty\":1}]','IT',3000,1000,4000,1,1,?,?,5)");
  ins.run("r1", "PP1", "CAP1", "Anna@Example.com"); ins.run("r2", "PP2", "CAP2", null);
  const before = JSON.stringify(env.MERCH_DB.db.prepare("SELECT * FROM orders").all());
  const a = await call(env, good({ paypal: "cap2" })), b = await call(env, good({ email: "nobody@example.com" }));
  assert.deepEqual(Object.keys(a.b), Object.keys(b.b)); assert.equal(a.b.receipt, b.b.receipt); assert.ok(!/r1|CAP1/.test(JSON.stringify(a.b)));
  assert.equal(JSON.stringify(env.MERCH_DB.db.prepare("SELECT * FROM orders").all()), before);
  age(env); const f = (await get(env)).b.withdrawals; assert.deepEqual(f.map((w) => w.orders.map((o) => o.ref).sort()), [["r1", "r2"], []]);
}));
test("feed: token, two-minute wait, and a cursor that never skips", () => mail(async () => {
  const env = mk(); assert.equal((await get(env, 0, "x".repeat(40))).status, 401); assert.equal((await get(mk({ MERCH_FEED_TOKEN_SHA256: "" }))).status, 503); assert.equal((await get(env, -1)).status, 400);
  for (let i = 0; i < 60; i++) await call(env, good({ email: `q${i}@example.com` }), "4.4.4." + i);
  assert.equal((await get(env)).b.withdrawals.length, 0, "too fresh"); age(env);
  env.MERCH_DB.db.prepare("UPDATE withdrawals SET created_at=? WHERE seq=55").run(Date.now());
  const one = (await get(env)).b.withdrawals; assert.equal(one.length, 50); const two = (await get(env, 50)).b.withdrawals;
  assert.deepEqual(two.map((w) => w.seq), [51, 52, 53, 54], "stops before a fresh row, even if later rows are old");
}));
test("the address code is erased after 30 days", () => mail(async () => {
  const env = mk(); await call(env, good()); assert.ok(rows(env)[0].ip_hash); age(env, 31 * 86_400_000); await call(env, good({ email: "b@example.com" }));
  assert.equal(rows(env)[0].ip_hash, null); assert.ok(rows(env)[1].ip_hash);
}));
test("the migration creates exactly the table in the schema", () => {
  const info = (s) => JSON.stringify(d1(s).db.prepare("PRAGMA table_info(withdrawals)").all()); assert.equal(info(sql("merch-migration-002-withdrawals.sql")), info(sql("merch-schema.sql"))); assert.ok(info(sql("merch-schema.sql")).length > 100);
});
