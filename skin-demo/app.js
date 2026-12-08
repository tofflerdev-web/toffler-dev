// toffler.dev skin demo - screens, language switch, camera, results, simulated chat.
// Privacy rule for this file: the photo stays in memory only. No network calls here;
// the only analysis call is analyse() in scanner.js.

import {
  STRINGS, METRIC_NAMES, SKIN_TYPES, BANDS, TIPS, REJECTIONS, LANGS, fill, labelText,
} from "./strings.js?v=19";
import {
  analyse, analyseReal, band, confidenceLevel, rejectionReason, summarise, METRICS,
  MAX_UPLOAD_BYTES, TARGET_LONG_SIDE,
} from "./scanner.js?v=19";

const LANG_KEY = "toffler-skin-lang";
// Cloudflare Turnstile (bot check). The site key is public by design; the secret lives in the relay.
const TURNSTILE_SITEKEY = "0x4AAAAAAGkPveRNKoAmjxxA";
const $ = (id) => document.getElementById(id);

const state = {
  lang: "it",
  stream: null,     // camera MediaStream
  photoUrl: null,   // blob: URL of the analysed photo
  result: null,     // last successful analysis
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
  if (state.result) renderResults(state.result);
  if (!$("chat").hidden && state.result) rerenderChat();
  const err = $("error-text");
  if (!$("screen-error").hidden) {
    err.textContent = err.dataset.reason ? REJECTIONS[lang][err.dataset.reason] : t(err.dataset.err || "errGeneric");
  }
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
      video: { facingMode: "user", width: { ideal: 1920 }, height: { ideal: 1080 } },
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

// ---------- photo: shrink to <= 1600 px long side, JPEG, <= 4 MB ----------
async function shrink(blob) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, TARGET_LONG_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.9));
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
function tsSettle(tok) { if (tsWaiter) { const w = tsWaiter; tsWaiter = null; w(tok); } }
function getTurnstileToken() {
  return new Promise((resolve) => {
    const ts = window.turnstile;
    if (!ts) { resolve(null); return; }
    tsWaiter = resolve;
    try {
      if (tsWidget === null) {
        tsWidget = ts.render("#ts", {
          sitekey: TURNSTILE_SITEKEY, execution: "execute", appearance: "interaction-only",
          language: state.lang, action: "skin_scan",
          callback: (tok) => tsSettle(tok),
          "error-callback": () => tsSettle(null),
          "expired-callback": () => tsSettle(null),
        });
      } else {
        ts.reset(tsWidget);
      }
      ts.execute(tsWidget);
    } catch (e) { tsSettle(null); }
    // A human may need to tick the box: allow time, then give up cleanly.
    setTimeout(() => { if (tsWaiter === resolve) tsSettle(null); }, 60000);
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
      res = token ? await analyseReal(img, { token }) : { ok: false, status: 403, body: { error: { code: "BOT_CHECK" } } };
    }
  } catch (e) {
    res = { ok: false, status: 0, body: null };
  }
  state.timers.forEach(clearTimeout); state.timers = [];
  if (res.ok && res.body && res.body.success) {
    state.result = res.body.data.analysis;
    // Real scan: "AI SCAN COMPLETE". A ?mock= demo still says DEMO DATA, so invented numbers never pass as a real scan.
    $("results-done").hidden = !!res.body.simulated;
    $("results-sim").hidden = !res.body.simulated;
    renderResults(state.result);
    $("chat").hidden = true; $("btn-chat").hidden = false;
    show("results");
  } else {
    forgetPhoto();
    const reason = res.status === 400 ? rejectionReason(res.body) : null;
    const isBot = res.status === 403 && res.body && res.body.error && res.body.error.code === "BOT_CHECK";
    const errKey = isBot ? "errBot" : res.status === 429 ? "errBusy" : res.status === 503 ? "errUnavailable" : "errGeneric";
    $("error-text").textContent = reason ? REJECTIONS[state.lang][reason] : t(errKey);
    $("error-text").dataset.reason = reason || "";
    $("error-text").dataset.err = errKey;
    show("error");
  }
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
  $("skin-type").textContent = SKIN_TYPES[L][a.cosmeticSkinType] || a.cosmeticSkinType;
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
  rerenderChat();
  $("chat").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---------- cleanup ----------
function forgetPhoto() {
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.photoUrl = null;
  state.result = null;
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
  $("btn-chat-close").addEventListener("click", () => { $("chat").hidden = true; $("btn-chat").hidden = false; });
  for (const b of document.querySelectorAll("[data-q]")) b.addEventListener("click", () => ask(b.dataset.q));
  $("btn-again").addEventListener("click", () => { resetAll(); show("capture"); });
  $("btn-delete").addEventListener("click", () => { resetAll(); show("intro"); toast(t("photoDeleted")); });
  window.addEventListener("pagehide", resetAll);
  setLang(pickLang());
  updateConsent();
}

init();
