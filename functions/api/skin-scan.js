// POST /api/skin-scan - server-side relay to the ScanSkin AI v2 API (Cloudflare Pages Function).
//
// Why it exists: the API key must never reach a browser (Partner API Guide v2, section 2).
// The key is the Pages secret SCANSKIN_API_KEY; without it this endpoint answers 503 and nothing is sent.
// Bot gate: every scan needs a Cloudflare Turnstile token (header X-Turnstile-Token), verified with the
// Pages secret TURNSTILE_SECRET before anything is sent upstream. No secret = 503 (fails closed).
//
// Rules:
//  - fixed upstream URL, options forced here (the client cannot choose them)
//  - same-origin requests only, JSON only, size cap, strict image data-URI check
//  - the photo is never logged or stored here; the request body is never written to a log
//  - only whitelisted fields go back to the browser (no quota, no upstream headers)
//  - CPU budget: the free plan allows 10 ms, so the base64 is checked and forwarded as text, never decoded

const UPSTREAM = "https://facial-scan.aihealthpred.com/v1/scan/analyze";
const OPTIONS_JSON = '{"include_confidence":true,"include_text":false}';
// Opt-in (header X-Skin-Views: 1): the same scan plus four image views. Adds ~5 s and a bigger answer.
const VIEW_KEYS = ["uv_simulated", "red_areas", "brown_spots", "pores_marked"];
const OPTIONS_VIEWS_JSON = `{"include_confidence":true,"include_text":false,"visual_views":${JSON.stringify(VIEW_KEYS)}}`;
const MAX_VIEW_CHARS = 2_500_000; // per image, as base64 text
const MAX_BODY_CHARS = 6_000_000; // a 4 MB image is ~5.4 MB as base64
const HEAD = /^\{"image":"data:image\/(jpeg|png|webp);base64,/;
const TIMEOUT_MS = 25_000;
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// One Turnstile check per scan. Returns true only on an explicit success from Cloudflare.
export async function verifyTurnstile(token, secret, ip) {
  if (!token || typeof token !== "string" || token.length > 2048) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const r = await fetch(SITEVERIFY, { method: "POST", body: form, signal: AbortSignal.timeout(10_000) });
    const d = await r.json();
    return d && d.success === true;
  } catch (e) {
    return false;
  }
}

const METRICS = [
  "texture", "pores", "redness", "oiliness", "fineLines", "firmness",
  "pigmentation", "hydration", "radiance", "aging", "darkCircles", "darkSpots",
];

function reply(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const fail = (status, code, extra = {}) => reply(status, { success: false, error: { code, ...extra } });

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v, max = 200) => (typeof v === "string" ? v.slice(0, max) : null);

// Keep only what the page shows. Anything else in the upstream answer is dropped.
export function pickAnalysis(a) {
  if (!a || typeof a !== "object" || !a.metrics) return null;
  const metrics = {};
  for (const id of METRICS) {
    const m = a.metrics[id];
    if (!m || num(m.score) === null) return null;
    metrics[id] = { score: m.score, label: str(m.label, 60) || "", confidence: num(m.confidence) ?? undefined };
    if (str(m.note)) metrics[id].note = str(m.note);
  }
  return {
    overallHealthScore: num(a.overallHealthScore),
    cosmeticSkinType: str(a.cosmeticSkinType, 30),
    metrics,
    disclaimer: str(a.disclaimer, 300),
  };
}

// Keep only the four views we show, as plain JPEG/PNG data URIs plus their small numbers.
// Checked by prefix and size only: no regex over megabytes (free plan CPU budget), and an
// <img> can never run a data:image/jpeg|png URI as code.
export function pickViews(v) {
  if (!v || typeof v !== "object") return null;
  const out = {};
  for (const k of VIEW_KEYS) {
    const x = v[k];
    if (!x || typeof x.image !== "string" || x.image.length > MAX_VIEW_CHARS) continue;
    if (!/^data:image\/(jpeg|png);base64,/.test(x.image.slice(0, 32))) continue;
    out[k] = { image: x.image };
    if (num(x.count) !== null) out[k].count = x.count;
    if (num(x.coverage) !== null) out[k].coverage = x.coverage;
    if (k === "uv_simulated") out[k].simulated = true;
  }
  return Object.keys(out).length ? out : null;
}

export async function handle(request, env) {
  if (request.method !== "POST") return fail(405, "METHOD");
  const key = env && env.SCANSKIN_API_KEY;
  if (!key || !(env && env.TURNSTILE_SECRET)) return fail(503, "NOT_CONFIGURED");

  // Same origin only: the browser always sends Origin on a cross-site or same-site POST.
  const self = new URL(request.url).origin;
  if (request.headers.get("Origin") !== self) return fail(403, "ORIGIN");
  if (!(request.headers.get("Content-Type") || "").startsWith("application/json")) return fail(415, "TYPE");
  const len = Number(request.headers.get("Content-Length") || 0);
  if (len > MAX_BODY_CHARS) return fail(413, "TOO_LARGE");

  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return fail(413, "TOO_LARGE");
  const head = HEAD.exec(text.slice(0, 64));
  if (!head || !text.endsWith('"}')) return fail(400, "BAD_IMAGE");
  const b64 = text.slice(head[0].length, -2);
  if (b64.length < 100 || /[^A-Za-z0-9+/=]/.test(b64)) return fail(400, "BAD_IMAGE");

  const human = await verifyTurnstile(request.headers.get("X-Turnstile-Token"), env.TURNSTILE_SECRET,
    request.headers.get("CF-Connecting-IP"));
  if (!human) return fail(403, "BOT_CHECK");

  const wantViews = request.headers.get("X-Skin-Views") === "1";
  const body = `{"image":"data:image/${head[1]};base64,${b64}","options":${wantViews ? OPTIONS_VIEWS_JSON : OPTIONS_JSON}}`;

  let up;
  try {
    up = await fetch(UPSTREAM, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    return fail(504, "UPSTREAM_TIMEOUT");
  }

  let data = null;
  try { data = await up.json(); } catch (e) { data = null; }

  if (up.status === 200 && data && data.success && data.data) {
    const analysis = pickAnalysis(data.data.analysis);
    if (!analysis) return fail(502, "UPSTREAM_SHAPE");
    const iq = (data.data.engineMeta && data.data.engineMeta.imageQuality) || {};
    const views = wantViews ? pickViews(data.data.views || (data.data.analysis && data.data.analysis.views)) : null;
    return reply(200, {
      success: true,
      data: {
        scanId: str(data.data.scanId, 64),
        analysis,
        ...(views ? { views } : {}),
        engineMeta: {
          version: str(data.data.engineMeta && data.data.engineMeta.version, 30),
          imageQuality: { qualityConfidence: num(iq.qualityConfidence), underEyeObstructed: iq.underEyeObstructed === true,
            faceWidthPx: num(iq.faceWidthPx), sharpness: num(iq.sharpness), exposure: num(iq.exposure), clippedSkinFraction: num(iq.clippedSkinFraction) },
        },
      },
    });
  }
  if (up.status === 400) {
    // Photo rejected (no scan used): pass the short reasons so the page can show its own message.
    const details = ((data && data.error && data.error.details) || []).filter((d) => typeof d === "string").slice(0, 5).map((d) => d.slice(0, 300));
    return fail(400, "BAD_REQUEST", { details });
  }
  if (up.status === 429) return fail(429, "BUSY");
  if (up.status === 401 || up.status === 403) return fail(502, "UPSTREAM_AUTH");
  return fail(502, "UPSTREAM");
}

export const onRequest = (context) => handle(context.request, context.env);
