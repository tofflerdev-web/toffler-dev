// Run: node --test skin-demo/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  analyse, band, confidenceLevel, rejectionReason, summarise, pickMock,
  METRICS, LABELS_BY_METRIC, SKIN_TYPE_VALUES, API_OPTIONS,
} from "../scanner.js";
import { PROFILES, REJECTION_BODIES } from "../mock-data.js";
import {
  STRINGS, METRIC_NAMES, LABEL_IT, SKIN_TYPES, BANDS, TIPS, REJECTIONS, labelText, fill,
} from "../strings.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = (f) => readFileSync(join(here, "..", f), "utf8");
// Strip comments before any textual check (CLAUDE.md: assert against code, not prose).
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
const stripHtml = (s) => s.replace(/<!--[\s\S]*?-->/g, "");

test("every mock profile has the 12 metrics with real API labels and valid numbers", () => {
  for (const [name, p] of Object.entries(PROFILES)) {
    assert.ok(SKIN_TYPE_VALUES.includes(p.cosmeticSkinType), name);
    assert.ok(p.overallHealthScore >= 0 && p.overallHealthScore <= 100, name);
    assert.deepEqual(Object.keys(p.metrics).sort(), [...METRICS].sort(), name);
    for (const id of METRICS) {
      const mt = p.metrics[id];
      assert.ok(LABELS_BY_METRIC[id].includes(mt.label), `${name}.${id} label "${mt.label}"`);
      assert.ok(Number.isInteger(mt.score) && mt.score >= 0 && mt.score <= 100, `${name}.${id} score`);
      assert.ok(mt.confidence >= 0 && mt.confidence <= 1, `${name}.${id} confidence`);
    }
  }
});

test("score bands follow guide 5.1 boundaries", () => {
  const cases = [[100, "excellent"], [90, "excellent"], [89, "good"], [75, "good"], [74, "moderate"],
    [50, "moderate"], [49, "poor"], [25, "poor"], [24, "severe"], [0, "severe"]];
  for (const [s, b] of cases) assert.equal(band(s), b, String(s));
});

test("confidence levels follow guide 6.1 boundaries", () => {
  const cases = [[1, "high"], [0.85, "high"], [0.84, "medium"], [0.65, "medium"], [0.64, "low"],
    [0.4, "low"], [0.39, "verylow"], [0.3, "verylow"], [undefined, "high"]];
  for (const [c, l] of cases) assert.equal(confidenceLevel(c), l, String(c));
});

test("analyse returns the real v2 response shape and is marked simulated", async () => {
  const blob = new Blob([new Uint8Array(1234)], { type: "image/jpeg" });
  const r = await analyse(blob, { delayMs: 0, force: "oily" });
  assert.equal(r.ok, true);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.simulated, true);
  const d = r.body.data;
  assert.match(d.scanId, /^scn_/);
  for (const k of ["overallHealthScore", "cosmeticSkinType", "metrics", "primaryConcerns", "skinStrengths",
    "skincareRecommendations", "lifestyleTips", "disclaimer"]) assert.ok(k in d.analysis, k);
  assert.ok(d.engineMeta && d.engineMeta.imageQuality, "engineMeta present (options object sent)");
  assert.equal(d.analysis.overallHealthScore, PROFILES.oily.overallHealthScore);
});

test("analyse does not let callers mutate the mock profiles", async () => {
  const blob = new Blob([new Uint8Array(10)]);
  const r = await analyse(blob, { delayMs: 0, force: "balanced" });
  r.body.data.analysis.metrics.texture.score = -1;
  assert.notEqual(PROFILES.balanced.metrics.texture.score, -1);
});

test("same photo size gives the same profile (deterministic like the real engine)", () => {
  assert.equal(pickMock(5000), pickMock(5000));
  const seen = new Set([0, 1, 2, 3].map((n) => pickMock(n)));
  assert.equal(seen.size, Object.keys(PROFILES).length);
});

test("rejections come back as HTTP 400 and map to our own reasons", async () => {
  const blob = new Blob([new Uint8Array(10)]);
  for (const reason of Object.keys(REJECTION_BODIES)) {
    const r = await analyse(blob, { delayMs: 0, force: reason });
    assert.equal(r.ok, false);
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, "BAD_REQUEST");
    assert.equal(rejectionReason(r.body), reason);
  }
  // The exact example from guide 9.3.
  assert.equal(rejectionReason({ error: { details: ["Photo is too dark to analyse. Retake in even, brighter light."] } }), "dark");
  assert.equal(rejectionReason({ error: { details: ["Something new"] } }), "generic");
  assert.equal(rejectionReason(null), "generic");
});

test("missing image is a 400, not a crash", async () => {
  const r = await analyse(null, { delayMs: 0 });
  assert.equal(r.status, 400);
});

test("unknown ?mock= value falls back to a normal profile", () => {
  assert.ok(pickMock(3, "drop table") in PROFILES);
});

test("summarise skips readings that could not be assessed", () => {
  const { concerns, strengths } = summarise(PROFILES.glasses);
  const ids = [...concerns, ...strengths].map((x) => x.id);
  assert.ok(!ids.includes("darkCircles"), "darkCircles has confidence 0.30");
  assert.ok(concerns.every((x) => x.score < 75));
  assert.ok(strengths.every((x) => x.score >= 75));
});

test("we call the API the fast way: confidence on, written text off", () => {
  assert.deepEqual({ ...API_OPTIONS }, { include_confidence: true, include_text: false });
});

test("Italian and English have exactly the same text keys", () => {
  for (const table of [STRINGS, METRIC_NAMES, SKIN_TYPES, BANDS, TIPS, REJECTIONS]) {
    assert.deepEqual(Object.keys(table.it).sort(), Object.keys(table.en).sort());
    for (const lang of ["it", "en"]) {
      for (const [k, v] of Object.entries(table[lang])) assert.ok(typeof v === "string" && v.trim(), `${lang}.${k} empty`);
    }
  }
});

test("every metric, skin type and API label has a translation", () => {
  for (const lang of ["it", "en"]) {
    for (const id of METRICS) {
      assert.ok(METRIC_NAMES[lang][id], `${lang} name ${id}`);
      assert.ok(TIPS[lang][id], `${lang} tip ${id}`);
    }
    for (const s of SKIN_TYPE_VALUES) assert.ok(SKIN_TYPES[lang][s], `${lang} skin ${s}`);
  }
  for (const id of METRICS) for (const label of LABELS_BY_METRIC[id]) {
    assert.ok(label in LABEL_IT, `LABEL_IT missing "${label}"`);
    assert.ok(labelText(id, label, "it"), `${id}/${label} has Italian text`);
  }
  assert.equal(labelText("fineLines", "minimal", "it"), "minime");
  assert.equal(labelText("pores", "minimal", "en"), "minimal");
});

test("every data-i18n key in the page exists", () => {
  const html = stripHtml(src("index.html"));
  const keys = [...html.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 30);
  for (const k of keys) assert.ok(k in STRINGS.it && k in STRINGS.en, `missing key ${k}`);
  // Chat question buttons map to q<Name> keys.
  for (const m of html.matchAll(/data-q="(\w+)"/g)) assert.ok("q" + m[1] in STRINGS.en, m[1]);
});

test("fill replaces placeholders and leaves unknown ones alone", () => {
  assert.equal(fill("{a} and {b}", { a: 1 }), "1 and {b}");
});

test("page privacy: strict CSP, only our own relay, nothing third-party", () => {
  const html = stripHtml(src("index.html"));
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(csp, "CSP meta present");
  for (const d of ["connect-src 'self'", "script-src 'self'", "style-src 'self'", "object-src 'none'"]) {
    assert.ok(csp[1].includes(d), d);
  }
  assert.ok(!/unsafe-inline|unsafe-eval/.test(csp[1]));
  assert.ok(/<meta name="robots" content="noindex">/.test(html));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), "no inline scripts");
  assert.ok(!/\sstyle="/.test(html), "no inline style attributes");
  // The ONLY third-party resource: Cloudflare Turnstile (bot check), allowed by CSP and nothing else.
  // <a href> is a link the visitor clicks, not something the page loads: count resources without anchors.
  const ext = [...html.replace(/<a\b[^>]*>/g, "").matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ext, ["https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"]);
  // The ONLY outgoing link: the partner credit in the footer (George, 2026-12-08), opened without an opener.
  const links = [...html.matchAll(/<a\b[^>]*\bhref="(https?:[^"]+)"[^>]*>/g)];
  assert.deepEqual(links.map((m) => m[1]), ["https://www.scanskinai.com"]);
  assert.ok(/rel="noopener"/.test(links[0][0]), "external link uses rel=noopener");
  assert.ok(csp[1].includes("frame-src https://challenges.cloudflare.com"));
  for (const f of ["app.js", "scanner.js", "strings.js", "mock-data.js"]) {
    const code = stripJs(src(f));
    for (const bad of ["fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon", "EventSource", "innerHTML", "eval("]) {
      assert.ok(!code.includes(bad), `${f} uses ${bad}`);
    }
    assert.ok(!/https?:\/\//.test(code), `${f} names an absolute URL`);
  }
  // The only network call of the page: scanner.js -> our same-origin relay.
  const sc = stripJs(src("scanner.js"));
  assert.ok(sc.includes('RELAY_URL = "/api/skin-scan"'));
  assert.ok(!stripJs(src("app.js")).includes("fetch"), "app.js never calls the network");
  assert.ok(!/@import|url\(\s*["']?https?:/.test(src("style.css")), "css loads nothing external");
});

test("the photo is cleaned up: camera tracks stopped and blob URL revoked", () => {
  const code = stripJs(src("app.js"));
  assert.ok(code.includes("getTracks()") && code.includes(".stop()"));
  assert.ok(code.includes("URL.revokeObjectURL"));
  assert.ok(code.includes('addEventListener("pagehide"'));
});

// ---------- real-scan client path (stubbed network) ----------
import { analyseReal, toDataUri, RELAY_URL } from "../scanner.js";

const jsonRes = (status, body) => ({ status, json: async () => body });

test("real scan posts a JSON data URI to our relay only", async () => {
  const calls = [];
  const blob = new Blob([new Uint8Array([255, 216, 255, 1, 2, 3])], { type: "image/jpeg" });
  const r = await analyseReal(blob, { token: "tok123", fetchImpl: async (url, init) => { calls.push({ url, init }); return jsonRes(200, { success: true, data: { analysis: PROFILES.balanced } }); } });
  assert.equal(calls[0].init.headers["X-Turnstile-Token"], "tok123");
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, RELAY_URL);
  const sent = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(sent), ["image"], "the page sends no options: the relay sets them");
  assert.equal(sent.image, await toDataUri(blob));
  assert.match(sent.image, /^data:image\/jpeg;base64,/);
});

test("real scan never falls back to example results", async () => {
  const blob = new Blob([new Uint8Array(10)], { type: "image/jpeg" });
  const down = await analyseReal(blob, { fetchImpl: async () => { throw new Error("offline"); } });
  assert.deepEqual([down.ok, down.status, down.body], [false, 0, null]);
  const busy = await analyseReal(blob, { fetchImpl: async () => jsonRes(429, { success: false, error: { code: "BUSY" } }) });
  assert.equal(busy.ok, false);
  assert.equal(busy.status, 429);
  const odd = await analyseReal(blob, { fetchImpl: async () => jsonRes(200, { success: true }) });
  assert.equal(odd.ok, false, "200 without analysis is not a result");
});

test("new consent and error texts exist in both languages", () => {
  for (const k of ["consentPhoto", "resultsSim", "errBusy", "errUnavailable"]) {
    assert.ok(STRINGS.it[k] && STRINGS.en[k], k);
  }
  for (const lang of ["it", "en"]) {
    const all = Object.values(STRINGS[lang]).join(" ");
    assert.ok(/7/.test(STRINGS[lang].terms2) && /ScanSkin AI/.test(STRINGS[lang].terms2), "terms say where the photo goes");
    assert.ok(!/(never leaves|non lascia il tuo dispositivo)/.test(all), `${lang}: old "photo never leaves" promise must be gone`);
  }
});

test("live wording: no leftover preview or simulated claims in the terms", () => {
  for (const lang of ["it", "en"]) {
    const t = STRINGS[lang];
    const terms = [t.termsTitle, t.terms1, t.terms2, t.terms3, t.terms4, t.terms5, t.simNote, t.consentText].join(" ");
    assert.ok(!/(simulat|anteprima|preview|example|esempi|local demo)/i.test(terms), `${lang}: ${terms.match(/(simulat|anteprima|preview|example|esempi|local demo)/i)}`);
    assert.match(t.poweredBy, /ScanSkin AI & Ivy AI/);
  }
});

// ---- 2026-12-08 (George): result tag + powered-by link ----
const SKIN = join(dirname(fileURLToPath(import.meta.url)), "..");
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

test("result tags: AI SCAN COMPLETE for real scans, DEMO DATA only for ?mock=, no 'example results' left", () => {
  assert.equal(STRINGS.en.resultsDone, "AI SCAN COMPLETE");
  assert.equal(STRINGS.it.resultsDone, "SCANSIONE AI COMPLETATA");
  for (const lang of ["it", "en"]) {
    assert.ok(!/(example results|risultati di esempio)/i.test(Object.values(STRINGS[lang]).join(" ")), lang);
  }
  const app = readFileSync(join(SKIN, "app.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(/\$\("results-done"\)\.hidden = !!res\.body\.simulated;/.test(app), "done tag hides on simulated results");
  assert.ok(/\$\("results-sim"\)\.hidden = !res\.body\.simulated;/.test(app), "demo tag shows only on simulated results");
  const html = stripHtml(readFileSync(join(SKIN, "index.html"), "utf8"));
  assert.ok(/id="results-done" hidden data-i18n="resultsDone"/.test(html));
  assert.ok(/id="results-sim" hidden data-i18n="resultsSim"/.test(html));
});

test("hidden result tags really hide (.sim-tag display must not beat [hidden])", () => {
  const css = stripCss(readFileSync(join(SKIN, "style.css"), "utf8"));
  assert.ok(/\.sim-tag\[hidden\]\s*\{\s*display:\s*none;?\s*\}/.test(css));
});

test("footer: Powered by ScanSkin AI & Ivy AI links to www.scanskinai.com in a new tab", () => {
  const html = stripHtml(readFileSync(join(SKIN, "index.html"), "utf8"));
  const a = html.match(/<a class="powered"[^>]*>[^<]*<\/a>/);
  assert.ok(a, "powered-by is a link");
  assert.ok(a[0].includes('href="https://www.scanskinai.com"'));
  assert.ok(a[0].includes('target="_blank"') && a[0].includes('rel="noopener"'));
  for (const lang of ["it", "en"]) assert.equal(STRINGS[lang].poweredBy, "Powered by ScanSkin AI & Ivy AI");
});
