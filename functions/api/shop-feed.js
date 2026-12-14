// GET /api/shop-feed - one public JSON for the Core2 POS (and any thin client): what the shop sells right now.
// Same numbers as the web shop (price, shipping and countries are DERIVED from merch.js, never copied), stock live,
// device-ready JPEG images with sha256. No order data, no secrets.
import { CAP, PRICE_CENTS, SIZES, DESIGNS, EUROPE, WORLD, configured, stock, shippingCents, FREE_ITALY_CENTS, FREE_EUROPE_CENTS, FREE_WORLD_CENTS, json } from "../_lib/merch.js";
import { CORE2_ASSETS } from "../_lib/core2-assets.js";

export async function onRequestGet({ request, env }) {
  const origin = new URL(request.url).origin;
  let s = { cap: CAP, sold: 0, remaining: 0 };
  let ok = false;
  if (env.MERCH_DB) { try { s = await stock(env.MERCH_DB); ok = true; } catch { /* db not ready: report closed */ } }
  const open = configured(env) && ok && s.remaining > 0;
  return json({
    v: 1, open, soldOut: configured(env) && ok && s.remaining === 0,
    cap: CAP, sold: s.sold, remaining: s.remaining, priceCents: PRICE_CENTS, currency: "EUR", sizes: SIZES,
    shipping: {
      IT: { cents: shippingCents("IT", 0), freeFromCents: FREE_ITALY_CENTS },
      EU: { cents: shippingCents("DE", 0), freeFromCents: FREE_EUROPE_CENTS, countries: EUROPE },
      WORLD: { cents: shippingCents("US", 0), freeFromCents: FREE_WORLD_CENTS, countries: WORLD.filter((c) => c !== "IT" && !EUROPE.includes(c)) },
    },
    designs: Object.entries(DESIGNS).map(([id, name]) => ({
      id, name,
      images: (CORE2_ASSETS[id] || []).map((i) => ({ kind: i.kind, url: origin + i.path, sha256: i.sha256, bytes: i.bytes, w: i.w, h: i.h })),
    })),
  });
}
