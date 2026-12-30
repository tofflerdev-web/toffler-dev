// toffler.dev skin demo - screens, language switch, camera, results, simulated chat.
// Privacy rule for this file: the photo stays in memory only. No network calls here;
// the only analysis call is analyse() in scanner.js.

import {
  STRINGS, METRIC_NAMES, SKIN_TYPES, BANDS, TIPS, REJECTIONS, LANGS, fill, labelText, PHOTOTYPE_TEXT, UV_KEYS,
} from "./strings.js?v=22";
import { drawMina, moodFor, highlights } from "./mina.js?v=22";
import { PHOTOTYPES, DEFAULT_PHOTOTYPE, UV_LEVELS, DEFAULT_UV, SPF_OPTIONS, sunAdvice } from "./sun.js?v=22";
import { buildReport } from "./report.js?v=22";
import {
  analyse, analyseReal, band, confidenceLevel, photoVerdict, rejectionReason, skinTypeClear, summarise, METRICS,
  MAX_UPLOAD_BYTES, TARGET_LONG_SIDE,
} from "./scanner.js?v=22";

const LANG_KEY = "toffler-skin-lang";
// Cloudflare Turnstile (bot check). The site key is public by design; the secret lives in the relay.
const TURNSTILE_SITEKEY = "0x4AAAAAAGkPveRNKoAmjxxA";
// Skin maps (engine image views) are opt-in until proven on the live engine: add ?views=1 to the page URL.
const VIEWS_ON = new URLSearchParams(location.search).get("views") === "1";
const $ = (id) => document.getElementById(id);

const state = {
  lang: "it",
  stream: null,     // camera MediaStream
  photoUrl: null,   // blob: URL of the analysed photo
  result: null,     // last successful analysis
  demo: false,      // true when the result is ?mock= example data
  views: null,      // engine image views (real scan with ?views=1 only), kept in memory
  phototype: DEFAULT_PHOTOTYPE,
  uv: DEFAULT_UV,
  spf: 30,
  timers: [],
};

// ---------- language ----------
function pickLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (LANGS.includes(saved)) return saved;
  } catch (e) { /* storage blocked: fall through */ }
  const nav = (navigator.language || "it").toLowerCase();
  return nav.startsWith("it") ? "it" : "en";
}

function t(key) { return STRINGS[state.lang][key] ?? key; }

function setLang(lang) {
  state.lang = lang;
  try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* ignore */ }
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll("[data-i18n-aria]")) el.setAttribute("aria-label", t(el.dataset.i18nAria));
  for (const b of document.querySelectorAll("[data-lang]")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
  const privacy = lang === "it" ? "/privacy" : "/privacy-en";
  $("privacy-link").href = privacy;
  $("privacy-foot").href = privacy;
  document.title = t("title") + " - toffler.dev";
  renderSun();
  if (state.result) renderResults(state.result);
  if (!$("chat").hidden && state.result) rerenderChat();
  if (state.error) paintError();
}

// ---------- screens ----------
const SCREENS = ["intro", "consent", "capture", "analysing", "results", "error"];
function show(name) {
  for (const s of SCREENS) $("screen-" + s).hidden = s !== name;
  if (name !== "capture") stopCamera();
  window.scrollTo({ top: 0, behavior: "smooth" });
  const heading = $("screen-" + name).querySelector("h1, h2");
  if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
}

function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 2500);
}

// ---------- consent ----------
function updateConsent() {
  $("btn-consent").disabled = !($("chk-age").checked && $("chk-photo").checked && $("chk-terms").checked);
}

// ---------- camera ----------
async function openCamera() {
  const msg = $("capture-msg");
  msg.hidden = true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    msg.textContent = t("cameraError"); msg.hidden = false; return;
  }
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 2560 }, height: { ideal: 1920 } },
      audio: false,
    });
    const v = $("video");
    v.srcObject = state.stream;
    v.hidden = false;
    await v.play();
    $("stage").classList.add("live");
    $("btn-camera").hidden = true;
    $("btn-snap").hidden = false;
  } catch (e) {
    stopCamera();
    msg.textContent = t("cameraError");
    msg.hidden = false;
  }
}

function stopCamera() {
  if (state.stream) for (const tr of state.stream.getTracks()) tr.stop();
  state.stream = null;
  const v = $("video");
  if (v) { v.srcObject = null; v.hidden = true; }
  $("stage")?.classList.remove("live");
  if ($("btn-camera")) { $("btn-camera").hidden = false; $("btn-snap").hidden = true; }
}

function snap() {
  const v = $("video");
  if (!v.videoWidth) return;
  const c = document.createElement("canvas");
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext("2d").drawImage(v, 0, 0);
  stopCamera();
  c.toBlob((blob) => { if (blob) prepareAndAnalyse(blob); }, "image/jpeg", 0.92);
}

// ---------- photo: shrink to TARGET_LONG_SIDE, JPEG, about 1.2 MB ----------
async function shrink(blob) {
  const bmp = await createImageBitmap(blob);
  const long = Math.max(bmp.width, bmp.height);
  let out;
  // Keep the pixels, trim the bytes first: the relay has a 10 ms CPU budget and ~1.5 MB already takes most of it.
  for (const [side, q] of [[TARGET_LONG_SIDE, 0.9], [TARGET_LONG_SIDE, 0.8], [TARGET_LONG_SIDE, 0.72], [1600, 0.72]]) {
    const scale = Math.min(1, side / long);
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    out = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", q));
    c.width = c.height = 0; // give the memory back at once (older phones)
    if (out.size <= 1_200_000) break;
  }
  bmp.close?.();
  return out;
}

async function onFile(ev) {
  const f = ev.target.files && ev.target.files[0];
  ev.target.value = "";
  if (!f) return;
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) {
    const msg = $("capture-msg"); msg.textContent = t("fileError"); msg.hidden = false; return;
  }
  prepareAndAnalyse(f);
}

async function prepareAndAnalyse(raw) {
  let img;
  try {
    img = await shrink(raw);
  } catch (e) {
    const msg = $("capture-msg"); msg.textContent = t("fileError"); msg.hidden = false; return;
  }
  if (img.size > MAX_UPLOAD_BYTES) {
    const msg = $("capture-msg"); msg.textContent = t("fileError"); msg.hidden = false; return;
  }
  forgetPhoto();
  state.photoUrl = URL.createObjectURL(img);
  runAnalysis(img);
}

// ---------- Turnstile: one fresh token per real scan ----------
let tsWidget = null;
let tsWaiter = null;
let tsCode = ""; // why the last check failed, shown small on the error screen
function tsSettle(tok) { $("ts-hint").hidden = true; if (tsWaiter) { const w = tsWaiter; tsWaiter = null; w(tok); } }
async function getTurnstileToken() {
  tsCode = "";
  $("ts-hint").hidden = true;
  // The Cloudflare script loads async: on a slow phone it may arrive after the photo.
  for (let i = 0; i < 40 && !window.turnstile; i++) await new Promise((r) => setTimeout(r, 250));
  return new Promise((resolve) => {
    const ts = window.turnstile;
    if (!ts) { tsCode = "script"; resolve(null); return; }
    tsWaiter = resolve;
    try {
      if (tsWidget === null) {
        tsWidget = ts.render("#ts", {
          sitekey: TURNSTILE_SITEKEY, execution: "execute", appearance: "interaction-only",
          language: state.lang, action: "skin_scan",
          callback: (tok) => tsSettle(tok),
          "before-interactive-callback": () => { $("ts-hint").hidden = false; $("ts").scrollIntoView({ block: "center" }); },
          "after-interactive-callback": () => { $("ts-hint").hidden = true; },
          "error-callback": (code) => { tsCode = String(code || "error"); tsSettle(null); return true; },
          "expired-callback": () => { tsCode = "expired"; tsSettle(null); },
        });
      } else {
        ts.reset(tsWidget);
      }
      ts.execute(tsWidget);
    } catch (e) { tsCode = "render"; tsSettle(null); }
    // A human may need to tick the box: allow time, then give up cleanly.
    setTimeout(() => { if (tsWaiter === resolve) { tsCode = "timeout"; tsSettle(null); } }, 120000);
  });
}

// ---------- analysis ----------
function animateSteps() {
  const items = [...$("steps").children];
  items.forEach((li) => li.classList.remove("done", "now"));
  items.forEach((li, i) => {
    state.timers.push(setTimeout(() => {
      items.forEach((x, j) => { x.classList.toggle("done", j < i); x.classList.toggle("now", j === i); });
    }, i * 600));
  });
}

async function runAnalysis(img) {
  show("analysing");
  animateSteps();
  // ?mock=<profile> shows EXAMPLE results (for demos and tests); otherwise the real scan runs.
  const force = new URLSearchParams(location.search).get("mock");
  let res;
  try {
    if (force) {
      res = await analyse(img, { force });
    } else {
      const token = await getTurnstileToken();
      res = token ? await analyseReal(img, { token, views: VIEWS_ON }) : { ok: false, status: 403, body: { error: { code: "BOT_CHECK" } } };
    }
  } catch (e) {
    res = { ok: false, status: 0, body: null };
  }
  state.timers.forEach(clearTimeout); state.timers = [];
  if (res.ok && res.body && res.body.success) {
    state.result = res.body.data.analysis;
    state.demo = !!res.body.simulated;
    state.views = (res.body.data.views && typeof res.body.data.views === "object") ? res.body.data.views : null;
    // Real scan: "AI SCAN COMPLETE". A ?mock= demo still says DEMO DATA, so invented numbers never pass as a real scan.
    $("results-done").hidden = !!res.body.simulated;
    $("results-sim").hidden = !res.body.simulated;
    const v = photoVerdict(res.body.data);
    state.partial = !v.ok; // a report the engine could hardly read says so everywhere: tag, Mina, PDF
    if (state.partial) $("results-done").hidden = true;
    $("results-partial").hidden = !state.partial;
    renderResults(state.result);
    $("chat").hidden = true; $("btn-chat").hidden = false;
    if (v.ok) { state.error = null; show("results"); }
    else showError({ weak: v, q: (res.body.data.engineMeta && res.body.data.engineMeta.imageQuality) || {} });
  } else {
    forgetPhoto();
    const reason = res.status === 400 ? rejectionReason(res.body) : null;
    const isBot = res.status === 403 && res.body && res.body.error && res.body.error.code === "BOT_CHECK";
    const errKey = isBot ? "errBot" : res.status === 429 ? "errBusy" : res.status === 503 ? "errUnavailable" : "errGeneric";
    showError({ reason, errKey, code: isBot ? tsCode : "" });
  }
}

function showError(e) { state.error = e; paintError(); show("error"); }

// Drawn from state, so a language switch keeps the tip and the code.
function paintError() {
  const { weak, q, reason, errKey, code } = state.error;
  const title = weak ? "weakTitle" : errKey === "errBot" ? "errBotTitle" : "errorTitle";
  $("error-title").dataset.i18n = title;
  $("error-title").textContent = t(title);
  $("error-text").textContent = weak ? t("weak_" + weak.tip) : reason ? REJECTIONS[state.lang][reason] : t(errKey) + (code ? ` (${code})` : "");
  const px = weak && typeof q.faceWidthPx === "number";
  // Small technical line: what to send us (or the engine's makers) when a photo keeps failing.
  $("error-stats").hidden = !weak;
  $("error-stats").textContent = weak ? `${px ? Math.round(q.faceWidthPx) : "?"} px · s ${q.sharpness ?? "?"} · e ${q.exposure ?? "?"} · q ${q.qualityConfidence ?? "?"} · ${weak.unread}+${weak.unsure}/12` : "";
  if (weak && state.demo) $("error-stats").textContent = `${t("resultsSim")} · ${$("error-stats").textContent}`;
  $("btn-partial").hidden = !weak || weak.unread === METRICS.length;
}

// ---------- results ----------
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function renderResults(a) {
  const L = state.lang;
  if (state.photoUrl) $("photo").src = state.photoUrl;
  $("photo").alt = t("resultsTitle");
  $("score").textContent = a.overallHealthScore;
  $("score-band").textContent = BANDS[L][band(a.overallHealthScore)];
  $("skin-type").textContent = (skinTypeClear(a) ? SKIN_TYPES[L][a.cosmeticSkinType] || a.cosmeticSkinType : t("typeUnclear"));
  const C = 2 * Math.PI * 52;
  const ring = $("ring-fg");
  ring.style.strokeDasharray = `${C}`;
  ring.style.strokeDashoffset = `${C * (1 - a.overallHealthScore / 100)}`;
  ring.dataset.band = band(a.overallHealthScore);

  const list = $("metrics");
  list.replaceChildren();
  for (const id of METRICS) {
    const mt = a.metrics[id];
    const lvl = confidenceLevel(mt.confidence);
    const li = el("li", "metric");
    const head = el("div", "m-head");
    head.append(el("span", "m-name", METRIC_NAMES[L][id]));
    if (lvl === "verylow") {
      head.append(el("span", "m-val muted", t("notAssessed")));
    } else {
      head.append(el("span", "m-val", `${mt.score} · ${labelText(id, mt.label, L)}`));
    }
    const bar = el("div", "bar");
    const fill_ = el("span", "fill");
    fill_.dataset.band = lvl === "verylow" ? "none" : band(mt.score);
    fill_.style.width = lvl === "verylow" ? "0%" : `${mt.score}%`;
    bar.append(fill_);
    li.append(head, bar);
    if (lvl === "low") li.append(el("small", "conf", t("lowConfidence")));
    list.append(li);
  }

  const { concerns, strengths } = summarise(a);
  const cList = $("concerns"); cList.replaceChildren();
  if (!concerns.length) cList.append(el("li", "plain", t("noConcerns")));
  for (const x of concerns) cList.append(el("li", null, METRIC_NAMES[L][x.id]));
  const sList = $("strengths"); sList.replaceChildren();
  for (const x of strengths) sList.append(el("li", null, METRIC_NAMES[L][x.id]));

  const tips = $("tips"); tips.replaceChildren();
  const tipIds = concerns.length ? concerns.map((x) => x.id) : ["hydration", "pigmentation"];
  for (const id of tipIds) {
    const li = el("li");
    li.append(el("strong", null, METRIC_NAMES[L][id] + ": "), document.createTextNode(TIPS[L][id]));
    tips.append(li);
  }
  renderMina(a);
  renderMaps();
  $("btn-pdf").disabled = false;
}

// ---------- Mina: face and words follow the score ----------
function minaVars(a) {
  const L = state.lang;
  const { best, weak } = highlights(a, METRICS, confidenceLevel);
  const name = (id) => METRIC_NAMES[L][id || "hydration"].toLowerCase();
  const bestScore = best && a.metrics[best] ? a.metrics[best].score : a.overallHealthScore;
  return { score: a.overallHealthScore, best: name(best), bestScore, weak: name(weak || best) };
}
function minaLine(a) {
  if (state.partial) return t("minaPartial");
  const mood = moodFor(a.overallHealthScore);
  return fill(t("mina" + mood[0].toUpperCase() + mood.slice(1)), minaVars(a));
}
function renderMina(a) {
  const mood = moodFor(a.overallHealthScore);
  drawMina(document, $("mina-art"), mood);
  $("mina-text").textContent = minaLine(a);
}

// ---------- Sun & SPF (local advice from the visitor's own picks) ----------
function pickBtn(cls, text, pressed, onClick, extra) {
  const b = el("button", cls, text);
  b.type = "button";
  b.setAttribute("aria-pressed", String(pressed));
  if (extra) for (const [k, v] of Object.entries(extra)) b.setAttribute(k, v);
  b.addEventListener("click", onClick);
  return b;
}
function sunLines() {
  const adv = sunAdvice(state.phototype, state.uv, state.spf);
  const lines = [];
  lines.push(adv.unprotected.unlimited ? t("sunBurnNone") : fill(t("sunBurn"), { min: adv.unprotected.minutes }));
  if (state.spf > 0) {
    lines.push(adv.protectedFor.unlimited ? fill(t("sunProtNone"), { spf: state.spf }) : fill(t("sunProt"), { spf: state.spf, min: adv.protectedFor.minutes }));
  }
  lines.push(fill(t("sunRec"), { spf: adv.recommended }));
  return lines;
}
function renderSun() {
  const L = state.lang;
  const types = $("sun-types"); types.replaceChildren();
  for (const p of PHOTOTYPES) {
    types.append(pickBtn("chip-btn ph", p, state.phototype === p, () => { state.phototype = p; renderSun(); }, { "data-ph": p, title: PHOTOTYPE_TEXT[L][p] }));
  }
  $("sun-type-text").textContent = `${state.phototype} · ${PHOTOTYPE_TEXT[L][state.phototype]}. ${t("sunTypeNote")}`;
  const uv = $("sun-uv"); uv.replaceChildren();
  for (const k of Object.keys(UV_LEVELS)) uv.append(pickBtn("chip-btn", t(UV_KEYS[k]), state.uv === k, () => { state.uv = k; renderSun(); }));
  const spf = $("sun-spf"); spf.replaceChildren();
  for (const s of SPF_OPTIONS) spf.append(pickBtn("chip-btn", s ? `SPF ${s}` : t("sunSpfNone"), state.spf === s, () => { state.spf = s; renderSun(); }));
  const lines = sunLines();
  const ul = $("sun-lines"); ul.replaceChildren();
  lines.forEach((l, i) => ul.append(el("li", i === lines.length - 1 ? "rec" : null, l)));
}

// ---------- skin maps: only the views the engine really returned ----------
const MAP_ORDER = ["uv_simulated", "red_areas", "brown_spots", "pores_marked"];
let mapView = null;
function mapCaption(key, v) {
  let cap = t("map" + key[0].toUpperCase() + key.slice(1));
  const count = key === "pores_marked" ? v.count : null;
  if (count != null) cap += " · " + fill(t("mapCount"), { n: count });
  if (key === "uv_simulated") cap += " · " + t("mapUvNote");
  return cap;
}
function renderMaps() {
  const card = $("maps");
  const keys = state.views ? MAP_ORDER.filter((k) => state.views[k] && typeof state.views[k].image === "string") : [];
  card.hidden = keys.length === 0;
  if (!keys.length) return;
  if (!keys.includes(mapView)) mapView = keys[0];
  const tabs = $("map-tabs"); tabs.replaceChildren();
  for (const k of keys) {
    tabs.append(pickBtn("chip-btn", t("map" + k[0].toUpperCase() + k.slice(1)), mapView === k, () => { mapView = k; renderMaps(); }));
  }
  $("map-img").src = state.views[mapView].image;
  $("map-img").alt = t("map" + mapView[0].toUpperCase() + mapView.slice(1));
  $("map-cap").textContent = mapCaption(mapView, state.views[mapView]);
}

// ---------- PDF report (built here in the browser; the photo is NOT in it) ----------
function buildReportData() {
  const a = state.result, L = state.lang;
  const bandKey = band(a.overallHealthScore);
  const { concerns, strengths } = summarise(a);
  const now = new Date();
  const adv = sunAdvice(state.phototype, state.uv, state.spf);
  const tipIds = concerns.length ? concerns.map((x) => x.id) : ["hydration", "pigmentation"];
  return {
    lang: L,
    title: t("pdfTitle"), sub: t("pdfSub"), dateLabel: t("pdfDate"),
    date: now.toLocaleDateString(L === "it" ? "it-IT" : "en-GB"), dateObj: now,
    tag: state.demo ? t("resultsSim") : state.partial ? t("resultsPartial") : t("resultsDone"), demo: state.demo, partial: state.partial, demoNote: t("pdfDemoNote"),
    score: a.overallHealthScore, band: bandKey, bandText: BANDS[L][bandKey], overallLabel: t("overall"),
    skinTypeLabel: t("skinType"), skinType: (skinTypeClear(a) ? SKIN_TYPES[L][a.cosmeticSkinType] || a.cosmeticSkinType : t("typeUnclear")),
    mood: moodFor(a.overallHealthScore), minaName: t("minaName"), minaRole: t("minaRole"), minaText: minaLine(a),
    metricsTitle: t("yourMetrics"),
    metrics: METRICS.map((id) => {
      const mt = a.metrics[id], lvl = confidenceLevel(mt.confidence);
      const none = lvl === "verylow";
      return {
        name: METRIC_NAMES[L][id], muted: none, band: band(mt.score), fill: none ? 0 : mt.score,
        value: none ? t("notAssessed") : `${mt.score} · ${labelText(id, mt.label, L)}`,
        note: lvl === "low" ? t("lowConfidence") : "",
      };
    }),
    strengthsTitle: t("strengths"), strengths: strengths.map((x) => METRIC_NAMES[L][x.id]),
    concernsTitle: t("concerns"), concerns: concerns.map((x) => METRIC_NAMES[L][x.id]), noConcerns: t("noConcerns"),
    detailsTitle: t("pdfDetails"), tipsTitle: t("tips"),
    tips: tipIds.map((id) => ({ name: METRIC_NAMES[L][id], text: TIPS[L][id] })),
    sun: {
      title: t("sunTitle"), note: t("sunNote"), lines: sunLines(),
      summary: `${t("sunTypeLabel")}: ${adv.type} · UV: ${t(UV_KEYS[adv.level])} · ${adv.spf ? "SPF " + adv.spf : t("sunSpfNone")}`,
    },
    disclaimer: t("disclaimer"), noPhoto: t("pdfNoPhoto"), contactLine: "tofflerdev@proton.me",
    poweredBy: t("poweredBy"),
    // One source of truth for the partner link: the footer anchor itself.
    poweredUrl: document.querySelector("a.powered").href,
    pageLabel: t("pdfPage"),
  };
}

function downloadPdf() {
  if (!state.result) return;
  try {
    const bytes = buildReport(buildReportData());
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${t("pdfFile")}-${new Date().toISOString().slice(0, 10)}.pdf`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    toast(t("pdfSaved"));
  } catch (e) {
    console.error("pdf report failed", e && e.message);
    toast(t("pdfError"));
  }
}

// ---------- simulated chat (local answers built from the results) ----------
const chatLog = []; // [{who:"me"|"bot", key, vars}] so it can be re-rendered in the other language

function answer(q) {
  const a = state.result;
  const L = state.lang;
  const { concerns, strengths } = summarise(a);
  if (q === "Score") return { key: "aScore", vars: { score: a.overallHealthScore, band: BANDS[L][band(a.overallHealthScore)] } };
  if (q === "Concern") {
    if (!concerns.length) return { key: "aConcernNone", vars: {} };
    const c = concerns[0];
    return { key: "aConcern", vars: { metric: METRIC_NAMES[L][c.id], score: c.score, label: labelText(c.id, c.label, L), tip: TIPS[L][c.id] } };
  }
  if (q === "Strength") {
    const s = strengths[0] || [...concerns].sort((x, y) => y.score - x.score)[0];
    if (!s) return { key: "aConcernNone", vars: {} };
    return { key: "aStrength", vars: { metric: METRIC_NAMES[L][s.id], score: s.score, label: labelText(s.id, s.label, L) } };
  }
  if (q === "Routine") {
    // Use the 2nd concern so it does not repeat the "weakest point" answer.
    const id = concerns.length > 1 ? concerns[1].id : concerns.length ? concerns[0].id : "hydration";
    const tip = TIPS[L][id];
    return { key: "aRoutine", vars: { tip: tip.charAt(0).toLowerCase() + tip.slice(1) } };
  }
  return { key: "aMedical", vars: {} };
}

function rerenderChat() {
  const log = $("chat-log");
  log.replaceChildren(el("p", "msg bot", t("chatHello")));
  for (const m of chatLog) {
    const text = m.who === "me" ? t("q" + m.q) : fill(t(m.key), answer(m.q).vars);
    log.append(el("p", "msg " + m.who, text));
  }
  log.scrollTop = log.scrollHeight;
}

function ask(q) {
  if (!state.result) return;
  chatLog.push({ who: "me", q });
  const a = answer(q);
  chatLog.push({ who: "bot", q, key: a.key });
  rerenderChat();
}

function openChat() {
  chatLog.length = 0;
  $("chat").hidden = false;
  $("btn-chat").hidden = true;
  drawMina(document, $("chat-mina"), moodFor(state.result.overallHealthScore));
  rerenderChat();
  $("chat").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---------- cleanup ----------
function forgetPhoto() {
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.photoUrl = null;
  state.result = null;
  state.views = null;
  state.demo = false;
  const mi = $("map-img");
  if (mi) mi.removeAttribute("src");
  if ($("maps")) $("maps").hidden = true;
  if ($("btn-pdf")) $("btn-pdf").disabled = true;
  const p = $("photo");
  if (p) p.removeAttribute("src");
  chatLog.length = 0;
}

function resetAll() {
  forgetPhoto();
  stopCamera();
  $("chat").hidden = true; $("btn-chat").hidden = false;
}

// ---------- wiring ----------
function init() {
  for (const b of document.querySelectorAll("[data-lang]")) b.addEventListener("click", () => setLang(b.dataset.lang));
  $("btn-partial").addEventListener("click", () => { state.error = null; show("results"); });
  for (const b of document.querySelectorAll("[data-go]")) b.addEventListener("click", () => show(b.dataset.go));
  $("btn-start").addEventListener("click", () => show("consent"));
  $("chk-age").addEventListener("change", updateConsent);
  $("chk-terms").addEventListener("change", updateConsent);
  $("chk-photo").addEventListener("change", updateConsent);
  $("btn-consent").addEventListener("click", () => show("capture"));
  $("btn-terms").addEventListener("click", () => $("terms").showModal());
  $("btn-terms-close").addEventListener("click", () => $("terms").close());
  $("btn-camera").addEventListener("click", openCamera);
  $("btn-snap").addEventListener("click", snap);
  $("file-input").addEventListener("change", onFile);
  $("btn-chat").addEventListener("click", openChat);
  $("btn-pdf").addEventListener("click", downloadPdf);
  $("btn-chat-close").addEventListener("click", () => { $("chat").hidden = true; $("btn-chat").hidden = false; });
  for (const b of document.querySelectorAll("[data-q]")) b.addEventListener("click", () => ask(b.dataset.q));
  $("btn-retake").addEventListener("click", () => { state.error = null; resetAll(); });
  $("btn-again").addEventListener("click", () => { resetAll(); show("capture"); });
  $("btn-delete").addEventListener("click", () => { resetAll(); show("intro"); toast(t("photoDeleted")); });
  window.addEventListener("pagehide", resetAll);
  setLang(pickLang());
  updateConsent();
}

init();
