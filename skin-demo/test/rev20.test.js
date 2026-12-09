// rev20 tests: sticky credit bar, PDF report, Mina, Sun & SPF, engine image views in the relay.
// Run: node --test skin-demo/test/*.test.js
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { enc, textWidth, wrap, Page, buildPdf } from "../pdf.js";
import { buildReport } from "../report.js";
import { MOODS, minaSpec, moodFor, highlights } from "../mina.js";
import { PHOTOTYPES, UV_LEVELS, SPF_OPTIONS, burnMinutes, recommendedSpf, sunAdvice } from "../sun.js";
import { band, METRICS, confidenceLevel } from "../scanner.js";
import { STRINGS } from "../strings.js";
import { PROFILES } from "../mock-data.js";
import { handle, pickViews } from "../../functions/api/skin-scan.js";

const here = dirname(fileURLToPath(import.meta.url));
const SKIN = join(here, "..");
const src = (f) => readFileSync(join(SKIN, f), "utf8");
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const latin = (bytes) => Buffer.from(bytes).toString("latin1");

// ---------- 1. footer / hidden / versions ----------
test("credit bar is sticky on every screen size and nothing else hides it", () => {
  const css = stripCss(src("style.css"));
  // the base .foot rule (outside any media query) is sticky to the bottom: phones too
  assert.ok(/\.foot\s*\{[^}]*position:\s*sticky;[^}]*bottom:\s*0/.test(css), "sticky base rule");
  assert.ok(/\.foot\s*\{[^}]*z-index:\s*\d+/.test(css), "above the cards");
  const html = src("index.html").replace(/<!--[\s\S]*?-->/g, "");
  assert.ok(/<footer class="foot">[\s\S]*class="powered"[\s\S]*<\/footer>/.test(html));
  // the footer must be a direct child of body (sticky needs the long scrolling parent)
  assert.ok(/<\/main>[\s\S]*<footer class="foot">/.test(html));
});

test("[hidden] always wins over our display rules (the rev19.1 .sim-tag bug, for every element)", () => {
  const css = stripCss(src("style.css"));
  assert.ok(/\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/.test(css));
  assert.ok(/\.sim-tag\[hidden\]/.test(css), "the old specific rule stays");
});

test("one version tag: every ?v= in index.html, app.js and the modules is the same number", () => {
  const files = ["index.html", "app.js", "report.js"];
  const found = new Set();
  for (const f of files) for (const m of src(f).matchAll(/\?v=(\d+)/g)) found.add(m[1]);
  assert.equal(found.size, 1, `versions: ${[...found]}`);
  // every local module import in app.js carries the tag (so a bump reaches the new modules too)
  for (const m of src("app.js").matchAll(/from "(\.\/[^"]+)"/g)) assert.ok(/\?v=\d+$/.test(m[1]), m[1]);
  assert.ok(/from "\.\/pdf\.js\?v=\d+"/.test(src("report.js")));
});

test("new modules obey the page privacy rules (no network, no innerHTML, no absolute URLs)", () => {
  for (const f of ["mina.js", "sun.js", "pdf.js", "report.js"]) {
    // The SVG XML namespace is an identifier, not a request: the only URL-looking string allowed.
    const code = stripJs(src(f)).replace('"http://www.w3.org/2000/svg"', '"NS"');
    for (const bad of ["fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon", "EventSource", "innerHTML", "eval(", "localStorage"]) {
      assert.ok(!code.includes(bad), `${f} uses ${bad}`);
    }
    assert.ok(!/https?:\/\//.test(code), `${f} names an absolute URL`);
  }
  // one source of truth for the partner link: read from the footer anchor, not typed again
  assert.ok(stripJs(src("app.js")).includes('querySelector("a.powered").href'));
});

// ---------- 2. PDF writer ----------
test("enc keeps Latin-1 accents, maps typographic quotes, replaces the rest", () => {
  assert.equal(enc("è à ù ò ì é"), "è à ù ò ì é");
  assert.equal(enc("\u2019").charCodeAt(0), 0x92);
  assert.equal(enc("日"), "?");
  assert.equal(enc("a\nb"), "a b");
});

test("text metrics: known Helvetica widths and wrapping", () => {
  assert.equal(Math.round(textWidth("Hello", 10)), Math.round((722 + 556 + 222 + 222 + 556) / 100));
  assert.ok(textWidth("Hello", 10, true) > textWidth("Hello", 10, false), "bold is wider");
  const lines = wrap("uno due tre quattro cinque sei sette", 10, false, 60);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(textWidth(l, 10) <= 60 || !l.includes(" "), l);
  assert.equal(lines.join(" "), "uno due tre quattro cinque sei sette");
});

test("buildPdf writes a valid file: header, xref offsets point at the objects, trailer", () => {
  const p = new Page();
  p.text("Hello (world) \\ è", 40, 60);
  p.rect(40, 80, 100, 20, { fill: "#f4a98f", r: 6 });
  p.link(40, 80, 100, 20, "https://example.invalid/");
  const bytes = buildPdf([p, new Page()], { title: "T", date: new Date(2026, 11, 9, 10, 0, 0) });
  const s = latin(bytes);
  assert.ok(s.startsWith("%PDF-1.4\n"));
  assert.ok(s.trimEnd().endsWith("%%EOF"));
  const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(s)[1]);
  assert.ok(s.slice(xrefAt).startsWith("xref\n0 "));
  const count = Number(/xref\n0 (\d+)\n/.exec(s.slice(xrefAt))[1]);
  const entries = [...s.slice(xrefAt).matchAll(/(\d{10}) 00000 n \n/g)].map((m) => Number(m[1]));
  assert.equal(entries.length, count - 1);
  entries.forEach((off, i) => assert.ok(s.slice(off).startsWith(`${i + 1} 0 obj`), `object ${i + 1} at ${off}`));
  assert.ok(s.includes("/Count 2"));
  assert.ok(s.includes("/Subtype /Link") && s.includes("(https://example.invalid/)"));
  assert.ok(s.includes("(Hello \\(world\\) \\\\ \u00e8) Tj"), "parens and backslash escaped, accent kept as one byte");
});

test("the PDF never embeds an image or the photo", () => {
  for (const f of ["pdf.js", "report.js"]) {
    const code = stripJs(src(f));
    for (const bad of ["DCTDecode", "/Image", "XObject", "toDataURL", "drawImage", "photo"]) assert.ok(!code.includes(bad), `${f}: ${bad}`);
  }
});

// ---------- 3. report ----------
function sampleData(over = {}) {
  const P = PROFILES.oily;
  return {
    lang: "en", title: "Skin report", sub: "Live demo · toffler.dev", dateLabel: "Date", date: "09/12/2026", dateObj: new Date(2026, 11, 9),
    tag: "AI SCAN COMPLETE", demo: false, demoNote: "Example data: this is not a real scan.",
    score: P.overallHealthScore, band: band(P.overallHealthScore), bandText: "average", overallLabel: "Overall score",
    skinTypeLabel: "Skin type", skinType: "combination", mood: moodFor(P.overallHealthScore), minaName: "Mina", minaRole: "your skin stylist",
    minaText: "You're at 68 out of 100.", metricsTitle: "The 12 metrics",
    metrics: METRICS.map((id) => ({ name: id, value: `${P.metrics[id].score} · ${P.metrics[id].label}`, fill: P.metrics[id].score, band: band(P.metrics[id].score) })),
    strengthsTitle: "Strengths", strengths: ["fineLines"], concernsTitle: "Needs care", concerns: ["pores", "oiliness"], noConcerns: "none",
    detailsTitle: "Details and tips", tipsTitle: "Tips", tips: [{ name: "Pores", text: "Cleanse well in the evening." }],
    sun: { title: "Sun & SPF", note: "Cosmetic estimate.", summary: "Phototype III", lines: ["a", "b", "c"] },
    disclaimer: "Cosmetic only.", noPhoto: "This report does not contain your photo.", contactLine: "x@example.invalid",
    poweredBy: "Powered by ScanSkin AI & Ivy AI", poweredUrl: "https://www.scanskinai.com/", pageLabel: "Page {n} of {total}",
    ...over,
  };
}

test("report: two A4 pages, real-scan tag, partner link, no photo line missing", () => {
  const s = latin(buildReport(sampleData()));
  assert.ok(s.includes("/Count 2") && s.includes("/MediaBox [0 0 595 842]"));
  assert.ok(s.includes("(AI SCAN COMPLETE) Tj"));
  assert.ok(!s.includes("(DEMO DATA)"));
  assert.ok(s.includes("(Powered by ScanSkin AI & Ivy AI) Tj"));
  assert.ok(s.includes("(https://www.scanskinai.com/)"), "partner link annotation");
  assert.ok(s.includes("(Page 1 of 2) Tj") && s.includes("(Page 2 of 2) Tj"));
  assert.ok(s.includes("(This report does not contain your photo.) Tj"));
});

test("report: ?mock= example data says DEMO DATA, never AI SCAN COMPLETE (George's mix-up)", () => {
  const s = latin(buildReport(sampleData({ tag: "DEMO DATA", demo: true })));
  assert.ok(s.includes("(DEMO DATA) Tj"));
  assert.ok(!s.includes("AI SCAN COMPLETE"));
  assert.ok(s.includes("(Example data: this is not a real scan.) Tj"));
});

test("report: Italian accents survive and a long text never throws", () => {
  const s = latin(buildReport(sampleData({ minaText: "Perché sì, è già così: ".repeat(30), tips: Array.from({ length: 3 }, () => ({ name: "Lucidità", text: "Più testo ".repeat(40) })) })));
  assert.ok(s.includes("\u00e8"), "è as one WinAnsi byte");
  assert.ok(s.endsWith("%%EOF\n"));
});

test("report: no sun block when sun is null", () => {
  const s = latin(buildReport(sampleData({ sun: null })));
  assert.ok(!s.includes("(Sun & SPF)"));
});

test("report opens in a real PDF reader (pdfinfo) when poppler is installed", (t) => {
  let ok = true;
  try { execFileSync("pdfinfo", ["-v"], { stdio: "ignore" }); } catch (e) { ok = false; }
  if (!ok) return t.skip("pdfinfo not installed");
  const dir = mkdtempSync(join(tmpdir(), "skinpdf-"));
  const f = join(dir, "r.pdf");
  writeFileSync(f, buildReport(sampleData()));
  const out = execFileSync("pdfinfo", [f], { encoding: "utf8" });
  assert.match(out, /Pages:\s+2/);
  assert.match(out, /Page size:\s+595 x 842 pts \(A4\)/);
  assert.match(out, /Title:\s+Skin report/);
  const text = execFileSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8" });
  assert.ok(text.includes("AI SCAN COMPLETE") && text.includes("Powered by ScanSkin AI & Ivy AI"));
});

// ---------- 4. Mina ----------
test("Mina: five moods, each a different face; mood boundaries equal the score bands", () => {
  assert.deepEqual(MOODS, ["excellent", "good", "moderate", "poor", "severe"]);
  const faces = MOODS.map((m) => JSON.stringify(minaSpec(m).nodes));
  assert.equal(new Set(faces).size, 5, "all five faces differ");
  for (let s = 0; s <= 100; s++) assert.equal(moodFor(s), band(s), String(s));
  assert.equal(minaSpec("nonsense").mood, "good", "unknown mood falls back safely");
});

test("Mina: drawn only from plain data into SVG elements (no markup strings, no images)", () => {
  const code = stripJs(src("mina.js"));
  assert.ok(code.includes("createElementNS"));
  assert.ok(!/<img|<svg|href=|xlink/.test(code));
  const json = JSON.stringify(minaSpec("excellent"));
  assert.ok(!/script|onload|javascript:/i.test(json));
});

test("Mina's lines exist in both languages for every band and mention the score", () => {
  for (const lang of ["it", "en"]) for (const m of MOODS) {
    const text = STRINGS[lang]["mina" + m[0].toUpperCase() + m.slice(1)];
    assert.ok(text && text.includes("{score}"), `${lang} ${m}`);
  }
  // the gentlest band is not a diagnosis
  assert.match(STRINGS.en.minaSevere, /not a diagnosis/i);
  assert.match(STRINGS.it.minaSevere, /non è una diagnosi/i);
});

test("Mina's best-score line carries the number, so a problem-named metric (redness 95) never reads backwards", () => {
  for (const lang of ["it", "en"]) for (const m of ["excellent", "good", "moderate"]) {
    assert.ok(STRINGS[lang]["mina" + m[0].toUpperCase() + m.slice(1)].includes("{bestScore}"), `${lang} ${m}`);
  }
  assert.ok(stripJs(src("app.js")).includes("bestScore"));
});

test("the toast sits above the sticky credit bar", () => {
  const css = stripCss(src("style.css"));
  assert.ok(/\.toast\s*\{\s*bottom:\s*calc\(84px \+ env\(safe-area-inset-bottom\)\);\s*z-index:\s*10;\s*\}/.test(css));
  const foot = /\.foot\s*\{[^}]*z-index:\s*(\d+)/.exec(css);
  assert.ok(Number(foot[1]) < 10);
});

test("Mina highlights pick best and weakest readable metric, skipping very-low-confidence ones", () => {
  const a = JSON.parse(JSON.stringify(PROFILES.oily));
  a.metrics.darkCircles = { score: 1, label: "x", confidence: 0.1 };
  const h = highlights(a, METRICS, confidenceLevel);
  assert.equal(h.weak, "oiliness");
  assert.equal(h.best, "fineLines");
});

// ---------- 5. Sun & SPF ----------
test("sun: more UV burns sooner, higher SPF lasts longer, darker phototypes last longer", () => {
  const lv = Object.keys(UV_LEVELS);
  for (const t of PHOTOTYPES) {
    let prev = Infinity;
    for (const l of lv) {
      const b = burnMinutes(t, l, 0);
      const m = b.unlimited ? Infinity : b.minutes;
      assert.ok(m <= prev, `${t} ${l}`);
      prev = m;
    }
  }
  const val = (t, l, s) => { const b = burnMinutes(t, l, s); return b.unlimited ? Infinity : b.minutes; };
  for (const s of SPF_OPTIONS.slice(1)) assert.ok(val("III", "high", s) >= val("III", "high", 0));
  for (let i = 1; i < PHOTOTYPES.length; i++) assert.ok(val(PHOTOTYPES[i], "high", 0) >= val(PHOTOTYPES[i - 1], "high", 0));
  assert.equal(val("III", "veryhigh", 0), 25, "phototype III at UV 9 reddens in about 25 minutes");
  assert.equal(burnMinutes("X", "high"), null);
});

test("sun: very long safe times collapse to 'unlimited', never a silly number", () => {
  const b = burnMinutes("VI", "low", 50);
  assert.deepEqual(b, { minutes: null, unlimited: true });
});

test("sun: recommended SPF is higher for fair skin and strong UV", () => {
  assert.equal(recommendedSpf("I", "moderate"), 50);
  assert.equal(recommendedSpf("V", "moderate"), 30);
  assert.equal(recommendedSpf("VI", "high"), 50);
  assert.equal(recommendedSpf("IV", "low"), 15);
  const a = sunAdvice("III", "moderate", 30);
  assert.equal(a.recommended, 30);
  assert.equal(a.uvi, 4);
});

test("sun: phototype is never conflated with the scan's cosmetic skin type", () => {
  const code = stripJs(src("sun.js"));
  assert.ok(!/cosmeticSkinType|SKIN_TYPES/.test(code));
  assert.match(STRINGS.en.sunTypeNote, /not the skin type/i);
  assert.match(STRINGS.it.sunTypeNote, /non è il tipo di pelle/i);
});

test("no certification or user-count claims copied from the partner's page", () => {
  const all = JSON.stringify(STRINGS) + src("index.html");
  for (const bad of [/ISO\s*27001/i, /ISO\s*13485/i, /UKCA/i, /1M\+/, /NGOs/i]) assert.ok(!bad.test(all), String(bad));
});

// ---------- 6. relay: engine image views (opt-in) ----------
const ENV = { SCANSKIN_API_KEY: "TEST-KEY-NOT-REAL-123", TURNSTILE_SECRET: "TS-SECRET-NOT-REAL" };
const ORIGIN = "https://toffler.dev";
const GOOD = `{"image":"data:image/jpeg;base64,${"A".repeat(400)}"}`;
const realFetch = globalThis.fetch;
let upstream, upstreamData;
beforeEach(() => {
  upstream = [];
  upstreamData = {
    scanId: "scn_1", analysis: { ...PROFILES.balanced },
    views: {
      uv_simulated: { image: "data:image/jpeg;base64,AAAA", simulated: true },
      red_areas: { image: "data:image/jpeg;base64,BBBB", coverage: 0.065, junk: "x" },
      brown_spots: { image: "data:image/png;base64,CCCC", coverage: 0.2 },
      pores_marked: { image: "data:image/jpeg;base64,DDDD", count: 92 },
      wrinkle_lines: { image: "data:image/jpeg;base64,EEEE" },
      metric_panels: { grid: "x" },
    },
    engineMeta: { version: "2.1.0", imageQuality: { qualityConfidence: 0.9, underEyeObstructed: false } },
  };
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("challenges.cloudflare.com")) return new Response(JSON.stringify({ success: init.body.get("response") === "good-token" }));
    upstream.push({ url, init });
    return new Response(JSON.stringify({ success: true, data: upstreamData }), { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });
const req = (headers = {}) => new Request(`${ORIGIN}/api/skin-scan`, {
  method: "POST", body: GOOD, headers: { Origin: ORIGIN, "Content-Type": "application/json", "X-Turnstile-Token": "good-token", ...headers },
});

test("relay: without the opt-in header nothing changes - old options, no views in the answer", async () => {
  const res = await handle(req(), ENV);
  const sent = JSON.parse(upstream[0].init.body);
  assert.deepEqual(sent.options, { include_confidence: true, include_text: false });
  const body = JSON.parse(await res.text());
  assert.ok(!("views" in body.data));
});

test("relay: X-Skin-Views asks for exactly four views and returns only those, cleaned", async () => {
  const res = await handle(req({ "X-Skin-Views": "1" }), ENV);
  const sent = JSON.parse(upstream[0].init.body);
  assert.deepEqual(sent.options.visual_views, ["uv_simulated", "red_areas", "brown_spots", "pores_marked"]);
  assert.equal(sent.options.include_text, false);
  const body = JSON.parse(await res.text());
  assert.deepEqual(Object.keys(body.data.views).sort(), ["brown_spots", "pores_marked", "red_areas", "uv_simulated"]);
  assert.equal(body.data.views.pores_marked.count, 92);
  assert.equal(body.data.views.uv_simulated.simulated, true);
  assert.ok(!("junk" in body.data.views.red_areas));
  assert.ok(!JSON.stringify(body).includes("wrinkle_lines"));
});

test("relay: views are accepted from data.views or data.analysis.views; anything else is dropped", async () => {
  const v = upstreamData.views; delete upstreamData.views; upstreamData.analysis.views = v;
  const body = JSON.parse(await (await handle(req({ "X-Skin-Views": "1" }), ENV)).text());
  assert.ok(body.data.views && body.data.views.red_areas);
  assert.ok(!("views" in body.data.analysis), "analysis stays whitelisted");
});

test("pickViews rejects non-image data, oversize images and non-objects", () => {
  assert.equal(pickViews(null), null);
  assert.equal(pickViews("x"), null);
  assert.equal(pickViews({ red_areas: { image: "javascript:alert(1)" } }), null);
  assert.equal(pickViews({ red_areas: { image: "data:text/html;base64,PHNjcmlwdD4=" } }), null);
  assert.equal(pickViews({ red_areas: { image: "data:image/svg+xml;base64,PHN2Zz4=" } }), null);
  assert.equal(pickViews({ red_areas: { image: "data:image/jpeg;base64," + "A".repeat(2_600_000) } }), null);
  assert.ok(pickViews({ red_areas: { image: "data:image/jpeg;base64,AAAA", coverage: "x" } }).red_areas);
  assert.ok(!("coverage" in pickViews({ red_areas: { image: "data:image/jpeg;base64,AAAA", coverage: "x" } }).red_areas));
});

test("client: views are requested only on the explicit opt-in, and only via our relay", async () => {
  const { analyseReal } = await import("../scanner.js");
  const calls = [];
  const blob = new Blob([new Uint8Array([255, 216, 255, 1])], { type: "image/jpeg" });
  const f = async (url, init) => { calls.push({ url, init }); return { status: 200, json: async () => ({ success: true, data: { analysis: PROFILES.balanced } }) }; };
  await analyseReal(blob, { token: "t", fetchImpl: f });
  await analyseReal(blob, { token: "t", fetchImpl: f, views: true });
  assert.ok(!("X-Skin-Views" in calls[0].init.headers));
  assert.equal(calls[1].init.headers["X-Skin-Views"], "1");
  assert.ok(calls.every((c) => c.url === "/api/skin-scan"));
});
