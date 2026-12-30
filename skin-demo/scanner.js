// The ONE place that talks to the skin-analysis service.
// Phase 1 (now): a MOCK that never sends anything anywhere and returns fake results
// in the real ScanSkin AI v2 response shape.
// Phase 2: analyse() will POST the photo to our own server-side relay (the API key lives
// there, never in the page). The screens in app.js stay the same.

import { PROFILES, REJECTION_BODIES } from "./mock-data.js?v=22";

export const METRICS = [
  "texture", "pores", "redness", "oiliness", "fineLines", "firmness",
  "pigmentation", "hydration", "radiance", "aging", "darkCircles", "darkSpots",
];

// Every label the API can return, per metric (guide section 5.1).
export const LABELS_BY_METRIC = {
  texture: ["smooth", "moderate", "rough"],
  pores: ["minimal", "slightly enlarged", "enlarged", "significantly enlarged"],
  redness: ["none", "mild", "moderate", "significant"],
  oiliness: ["balanced", "slightly oily", "oily", "very oily"],
  fineLines: ["none", "minimal", "moderate", "pronounced"],
  firmness: ["excellent", "good", "fair", "poor"],
  pigmentation: ["even", "slightly uneven", "uneven", "significantly uneven"],
  hydration: ["well hydrated", "adequately hydrated", "slightly dehydrated", "dehydrated"],
  radiance: ["luminous", "moderate", "dull", "very dull"],
  aging: ["no signs", "early signs", "moderate signs", "advanced signs"],
  darkCircles: ["none", "mild", "moderate", "severe"],
  darkSpots: ["none", "minimal", "moderate", "significant"],
};

export const SKIN_TYPE_VALUES = ["normal", "dry", "oily", "combination", "sensitive"];

// The options we will send to the real API (guide section 8: fastest, we write our own copy).
export const API_OPTIONS = Object.freeze({ include_confidence: true, include_text: false });

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // API limit: 4 MB decoded
// The guide suggests 1200-1600 px, but also a face at least 800 px wide: an upright phone photo
// cut to 1600 is only ~900 px wide in total, so the face came out too small and fine detail was lost.
export const TARGET_LONG_SIDE = 2400;

// Score bands (guide 5.1).
export function band(score) {
  if (score >= 90) return "excellent";
  if (score >= 75) return "good";
  if (score >= 50) return "moderate";
  if (score >= 25) return "poor";
  return "severe";
}

// Confidence handling (guide 6.1): high / medium / low / verylow (< 0.40 = "could not assess").
export function confidenceLevel(c) {
  if (typeof c !== "number") return "high";
  if (c >= 0.85) return "high";
  if (c >= 0.65) return "medium";
  if (c >= 0.4) return "low";
  return "verylow";
}

// Is this scan good enough to show as a report? The engine answers 200 even when it could hardly
// read the photo. Three or more unreadable metrics, or half of them unreadable/uncertain = retake.
export function photoVerdict(data) {
  const m = data.analysis.metrics, q = (data.engineMeta && data.engineMeta.imageQuality) || {};
  const levels = METRICS.map((id) => confidenceLevel(m[id].confidence));
  const unread = levels.filter((l) => l === "verylow").length;
  const unsure = levels.filter((l) => l === "low").length;
  const n = (v) => typeof v === "number";
  // Numbers from the guide (4.2, 6.4): face 800 px, exposure 0.47-0.67, rejection at ~0.10 clipped.
  let tip = "sharp";
  if (q.underEyeObstructed) tip = "glasses";
  else if ((n(q.clippedSkinFraction) && q.clippedSkinFraction > 0.05) || (n(q.exposure) && q.exposure > 0.67)) tip = "bright";
  else if (n(q.exposure) && q.exposure < 0.47) tip = "dark";
  else if (n(q.faceWidthPx) && q.faceWidthPx < 800) tip = "closer";
  return { ok: unread < 3 && unread + unsure < 6, tip, unread, unsure };
}

// "Dry" skin with a usable "oily" reading contradicts itself: say it is not clear instead of picking one.
export function skinTypeClear(a) {
  const o = a.metrics.oiliness;
  return !(a.cosmeticSkinType === "dry" && confidenceLevel(o.confidence) !== "verylow" && /^(very )?oily$/.test(o.label));
}

// Map a 400 rejection to one of our own messages (we show our IT/EN text, not theirs).
export function rejectionReason(body) {
  const text = ((body && body.error && body.error.details) || []).join(" ").toLowerCase();
  if (/no face/.test(text)) return "noface";
  if (/too dark/.test(text)) return "dark";
  if (/overexpos|flash|strong light/.test(text)) return "bright";
  if (/blur|focus/.test(text)) return "blurry";
  return "generic";
}

// Lowest and highest metrics, skipping readings we could not assess.
export function summarise(analysis) {
  const usable = METRICS
    .map((id) => ({ id, ...analysis.metrics[id] }))
    .filter((x) => confidenceLevel(x.confidence) !== "verylow");
  const sorted = [...usable].sort((a, b) => a.score - b.score);
  return {
    concerns: sorted.filter((x) => x.score < 75).slice(0, 3),
    strengths: [...sorted].reverse().filter((x) => x.score >= 75).slice(0, 3),
  };
}

// Pick a fake profile. The same photo always gives the same result, like the real engine.
// "force" (from ?mock=... in the URL) picks a profile or a rejection for testing.
export function pickMock(sizeBytes, force) {
  if (force && (force in PROFILES || force in REJECTION_BODIES)) return force;
  const names = Object.keys(PROFILES);
  return names[Math.abs(Math.floor(sizeBytes)) % names.length];
}

let counter = 0;
function fakeScanId() {
  counter += 1;
  return "scn_demo" + Date.now().toString(36) + counter;
}

// The page only ever talks to our own relay (functions/api/skin-scan.js); the API key lives there.
export const RELAY_URL = "/api/skin-scan";

// Blob -> "data:image/jpeg;base64,..." (works in browsers and in Node for tests).
export async function toDataUri(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return `data:${blob.type || "image/jpeg"};base64,${btoa(bin)}`;
}

// Real scan. Returns { ok, status, body }. On ANY failure it returns ok:false:
// it never falls back to example results, which would show invented numbers as real.
export async function analyseReal(imageBlob, { fetchImpl = globalThis.fetch, token = "", views = false } = {}) {
  if (!imageBlob || typeof imageBlob.size !== "number") {
    return { ok: false, status: 400, body: { success: false, error: { code: "BAD_REQUEST", details: [] } } };
  }
  try {
    const image = await toDataUri(imageBlob);
    const res = await fetchImpl(RELAY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Turnstile-Token": token || "", ...(views ? { "X-Skin-Views": "1" } : {}) },
      body: JSON.stringify({ image }),
      credentials: "same-origin",
    });
    let body = null;
    try { body = await res.json(); } catch (e) { body = null; }
    const ok = res.status === 200 && !!(body && body.success && body.data && body.data.analysis);
    return { ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: null };
  }
}

// Returns { ok, status, body } like a fetch to the real API would. (MOCK: example results.)
export async function analyse(imageBlob, { force = null, delayMs = 2500 } = {}) {
  if (!imageBlob || typeof imageBlob.size !== "number") {
    return { ok: false, status: 400, body: { success: false, error: { code: "BAD_REQUEST", message: "Missing image.", details: [] } } };
  }
  if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));

  const pick = pickMock(imageBlob.size, force);
  if (pick in REJECTION_BODIES) {
    return {
      ok: false, status: 400,
      body: { success: false, error: { code: "BAD_REQUEST", message: "Image quality insufficient for analysis.", details: REJECTION_BODIES[pick] } },
    };
  }

  const p = PROFILES[pick];
  const metrics = {};
  for (const id of METRICS) metrics[id] = { ...p.metrics[id] };
  return {
    ok: true, status: 200,
    body: {
      success: true,
      simulated: true, // our marker: never present in a real response
      data: {
        scanId: fakeScanId(),
        processingMs: 2306,
        image: { mimeType: imageBlob.type || "image/jpeg", sizeBytes: imageBlob.size },
        analysis: {
          overallHealthScore: p.overallHealthScore,
          cosmeticSkinType: p.cosmeticSkinType,
          metrics,
          primaryConcerns: [], skinStrengths: [], skincareRecommendations: [], lifestyleTips: [],
          disclaimer: "This analysis is for cosmetic guidance only and does not constitute medical advice.",
        },
        quota: { scansUsed: 0, scansLimit: 0, scansRemaining: 0 },
        engineMeta: {
          version: "demo", calibration: "demo",
          modules: [],
          imageQuality: { ...p.imageQuality },
          processingMs: { cv_and_ai: 2300, visuals: 0, text: 0, total: 2306 },
        },
      },
    },
  };
}
