// Tests for the Pages Function functions/api/skin-scan.js with a stubbed upstream.
// Run: node --test skin-demo/test/
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { handle, pickAnalysis } from "../../functions/api/skin-scan.js";
import { PROFILES } from "../mock-data.js";

const KEY = "TEST-KEY-NOT-REAL-123";
const ENV = { SCANSKIN_API_KEY: KEY, TURNSTILE_SECRET: "TS-SECRET-NOT-REAL" };
let human; // siteverify answer
const ORIGIN = "https://toffler.dev";
const B64 = "A".repeat(400);
const GOOD = `{"image":"data:image/jpeg;base64,${B64}"}`;

let upstream; // [{url, init}]
let next;     // () => Response
const realFetch = globalThis.fetch;
beforeEach(() => {
  upstream = [];
  next = () => new Response(JSON.stringify({ success: true, data: {
    scanId: "scn_1", analysis: { ...PROFILES.balanced, primaryConcerns: ["x"] },
    quota: { scansUsed: 1, scansLimit: 500, scansRemaining: 499 },
    engineMeta: { version: "2.1.0", calibration: "c", modules: ["m"], imageQuality: { qualityConfidence: 0.9, underEyeObstructed: false, faceWidthPx: 1000 } },
  } }), { status: 200, headers: { "X-Upstream-Secret-Header": "nope" } });
  human = true;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("challenges.cloudflare.com")) {
      const f = init.body;
      assert.equal(f.get("secret"), "TS-SECRET-NOT-REAL");
      return new Response(JSON.stringify({ success: human && f.get("response") === "good-token" }));
    }
    upstream.push({ url, init }); return next();
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const req = (body = GOOD, headers = {}, method = "POST") => new Request(`${ORIGIN}/api/skin-scan`, {
  method, body: method === "POST" ? body : undefined,
  headers: { Origin: ORIGIN, "Content-Type": "application/json", "X-Turnstile-Token": "good-token", ...headers },
});
const json = async (res) => JSON.parse(await res.text());

test("happy path: fixed upstream, key server-side, options forced, whitelisted answer", async () => {
  const res = await handle(req(), ENV);
  assert.equal(res.status, 200);
  assert.equal(upstream.length, 1);
  assert.equal(upstream[0].url, "https://facial-scan.aihealthpred.com/v1/scan/analyze");
  assert.equal(upstream[0].init.headers.Authorization, `Bearer ${KEY}`);
  const sent = JSON.parse(upstream[0].init.body);
  assert.deepEqual(sent.options, { include_confidence: true, include_text: false });
  assert.equal(sent.image, `data:image/jpeg;base64,${B64}`);
  const text = await res.clone().text();
  assert.ok(!text.includes(KEY), "key never in the answer");
  const body = JSON.parse(text);
  assert.equal(body.success, true);
  assert.ok(!("quota" in body.data), "quota stripped");
  assert.ok(!("primaryConcerns" in body.data.analysis), "unlisted fields stripped");
  assert.deepEqual(Object.keys(body.data.engineMeta.imageQuality).sort(), ["clippedSkinFraction", "exposure", "faceWidthPx", "qualityConfidence", "sharpness", "underEyeObstructed"]);
  assert.equal(Object.keys(body.data.analysis.metrics).length, 12);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("X-Upstream-Secret-Header"), null);
});

test("client cannot smuggle its own options or fields", async () => {
  const sneaky = `{"image":"data:image/jpeg;base64,${B64}","options":{"visual_views":"all","include_text":true}}`;
  const res = await handle(req(sneaky), ENV);
  assert.equal(res.status, 400);
  assert.equal(upstream.length, 0);
  const quote = `{"image":"data:image/jpeg;base64,${B64}\\",\\"x\\":\\"y"}`;
  assert.equal((await handle(req(quote), ENV)).status, 400);
  assert.equal(upstream.length, 0);
});

test("no key configured: 503 and nothing sent", async () => {
  const res = await handle(req(), {});
  assert.equal(res.status, 503);
  assert.equal((await json(res)).error.code, "NOT_CONFIGURED");
  assert.equal(upstream.length, 0);
});

test("rejects other sites, wrong type, wrong method, non-images, oversize", async () => {
  const cases = [
    [req(GOOD, { Origin: "https://evil.example" }), 403],
    [req(GOOD, { Origin: "" }), 403],
    [req(GOOD, { "Content-Type": "text/plain" }), 415],
    [req(GOOD, {}, "GET"), 405],
    [req(`{"image":"data:image/svg+xml;base64,${B64}"}`), 400],
    [req(`{"image":"data:text/html;base64,${B64}"}`), 400],
    [req(`{"image":"data:image/jpeg;base64,${"A".repeat(50)}"}`), 400],
    [req(`{"image":"data:image/jpeg;base64,${B64}<script>"}`), 400],
    [req(`{"image":"data:image/jpeg;base64,${"A".repeat(6_000_001)}"}`), 413],
  ];
  for (const [r, status] of cases) assert.equal((await handle(r, ENV)).status, status);
  assert.equal(upstream.length, 0, "nothing reached the API");
});

test("photo rejection passes short reasons through; other upstream errors become codes", async () => {
  next = () => new Response(JSON.stringify({ success: false, error: { code: "BAD_REQUEST", details: ["Photo is too dark to analyse. Retake in even, brighter light."] } }), { status: 400 });
  let body = await json(await handle(req(), ENV));
  assert.deepEqual(body.error.details, ["Photo is too dark to analyse. Retake in even, brighter light."]);
  for (const [st, code, out] of [[401, "UPSTREAM_AUTH", 502], [403, "UPSTREAM_AUTH", 502], [429, "BUSY", 429], [500, "UPSTREAM", 502]]) {
    next = () => new Response(JSON.stringify({ success: false, error: { message: `has ${KEY}?` } }), { status: st });
    const res = await handle(req(), ENV);
    assert.equal(res.status, out);
    const t = await res.text();
    assert.equal(JSON.parse(t).error.code, code);
    assert.ok(!t.includes(KEY) && !t.includes("has "), "upstream message never echoed");
  }
});

test("upstream timeout or broken answer fails closed", async () => {
  globalThis.fetch = async (url) => { if (String(url).includes("challenges")) return new Response('{"success":true}'); throw new Error("timeout"); };
  assert.equal((await handle(req(), ENV)).status, 504);
  globalThis.fetch = async (url) => String(url).includes("challenges") ? new Response('{"success":true}') : new Response("not json", { status: 200 });
  assert.equal((await handle(req(), ENV)).status, 502);
  globalThis.fetch = async (url) => String(url).includes("challenges") ? new Response('{"success":true}') : new Response(JSON.stringify({ success: true, data: { analysis: { metrics: {} } } }), { status: 200 });
  assert.equal((await handle(req(), ENV)).status, 502);
});

test("pickAnalysis keeps only the shown fields", () => {
  const a = pickAnalysis({ ...PROFILES.glasses, extra: 1 });
  assert.deepEqual(Object.keys(a).sort(), ["cosmeticSkinType", "disclaimer", "metrics", "overallHealthScore"]);
  assert.equal(a.metrics.darkCircles.confidence, 0.3);
  assert.ok(a.metrics.darkCircles.note);
  assert.equal(pickAnalysis(null), null);
});

test("bot gate: no token, bad token or failed check never reaches ScanSkin AI", async () => {
  for (const [headers, label] of [[{ "X-Turnstile-Token": "" }, "empty"], [{ "X-Turnstile-Token": "forged" }, "forged"]]) {
    const res = await handle(req(GOOD, headers), ENV);
    assert.equal(res.status, 403, label);
    assert.equal((await json(res)).error.code, "BOT_CHECK");
  }
  human = false;
  assert.equal((await handle(req(), ENV)).status, 403, "siteverify says no");
  globalThis.fetch = async (url) => { if (String(url).includes("challenges")) throw new Error("down"); upstream.push(url); };
  assert.equal((await handle(req(), ENV)).status, 403, "siteverify unreachable fails closed");
  assert.equal(upstream.length, 0);
});

test("missing Turnstile secret fails closed with 503", async () => {
  const res = await handle(req(), { SCANSKIN_API_KEY: KEY });
  assert.equal(res.status, 503);
  assert.equal(upstream.length, 0);
});

test("bot check sits on the screen that is visible while it runs", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = (await readFile(new URL("../index.html", import.meta.url), "utf8")).replace(/<!--[\s\S]*?-->/g, "");
  const at = html.indexOf('id="ts"');
  const screen = [...html.slice(0, at).matchAll(/id="screen-(\w+)"/g)].at(-1)[1];
  assert.equal(html.split('id="ts"').length, 2);
  assert.equal(screen, "analysing");
});
