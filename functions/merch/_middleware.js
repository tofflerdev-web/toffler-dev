// Password gate for everything under /merch (page and images), HTTP Basic auth.
// The password is the Cloudflare Pages secret MERCH_PASSWORD, never in the repo.
// No secret set = locked for everyone (fail closed). Any user name is accepted.

const PRIVATE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

// Compare hashes so the time taken says nothing about the password.
async function same(a, b) {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function givenPassword(header) {
  if (!header || !header.startsWith("Basic ")) return null;
  try {
    const bytes = Uint8Array.from(atob(header.slice(6)), (c) => c.charCodeAt(0));
    const pair = new TextDecoder().decode(bytes);
    const colon = pair.indexOf(":");
    return colon < 0 ? null : pair.slice(colon + 1);
  } catch {
    return null;
  }
}

export async function onRequest({ request, env, next }) {
  if (!env.MERCH_PASSWORD) {
    return new Response("Locked: no password set yet.", { status: 503, headers: PRIVATE });
  }
  const given = givenPassword(request.headers.get("Authorization"));
  if (given === null || !(await same(given, env.MERCH_PASSWORD))) {
    return new Response("Password required.", {
      status: 401,
      headers: { ...PRIVATE, "WWW-Authenticate": 'Basic realm="toffler merch preview", charset="UTF-8"' },
    });
  }
  const res = await next();
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(PRIVATE)) out.headers.set(name, value);
  return out;
}
