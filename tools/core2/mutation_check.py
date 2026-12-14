#!/usr/bin/env python3
"""Mutation check for the Core2 POS + shared money path: break one line at a time, the suite MUST go red.
Edits sources in place and restores them (try/finally). Run from the repo root. Exit 1 if any mutant survives."""
import subprocess, sys, os
os.chdir(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TESTS = ["functions/_lib/test/merch.test.js", "functions/_lib/test/device.test.js"]
M = [  # (file, old, new, name)
 ("functions/_lib/device.js", "if (d !== 0) return null;", "if (false) return null;", "device token compare disabled"),
 ("functions/_lib/device.js", "want.length < 24", "want.length < 0", "no minimum token length"),
 ("functions/_lib/device.js", 'got.data?.status !== "APPROVED"', "false", "settle without the APPROVED check"),
 ("functions/_lib/device.js", "WHERE ref=? AND status='reserved'\").bind(ref)", "WHERE ref=?\").bind(ref)", "cancel can release paid orders"),
 ("functions/_lib/device.js", 'case "capturing": return "confirming";', 'case "capturing": return "paid";', "capturing reported as paid"),
 ("functions/_lib/device.js", 'key: "dev:"', 'key: "web:"', "device hold key prefix"),
 ("functions/_lib/capture.js", "c.amount?.value === euro(row.total_cents) && ", "", "capture amount check removed"),
 ("functions/_lib/capture.js", 'c.status === "COMPLETED" && ', "", "capture COMPLETED check removed"),
 ("functions/_lib/capture.js", "if (!(await claimForCapture(db, id))) {", "if (false) {", "capture claim removed"),
 ("functions/_lib/capture.js", 'if (row.status === "paid") return { status: 200, body: { ok: true, already: true } };', "", "idempotency removed"),
 ("functions/_lib/capture.js", "WHERE ref=? AND status='reserved'\").bind(row.ref).run();\n    return { status: 410", "WHERE ref=?\").bind(row.ref).run();\n    return { status: 410", "RACE: unconditional release overwrites the winner's capturing"),
 ("functions/api/device-order.js", "/(^|\\.)paypal\\.com$/.test(u.hostname)", "true", "approval link host not validated"),
 ("functions/api/device-order.js", 'await setStatus(env.MERCH_DB, ref, "released");', "", "failed PayPal create keeps the hold"),
 ("functions/api/device-order.js", "auth.key);", '"1.2.3.4");', "device shares one hold key"),
 ("functions/api/device-order.js", "const auth = await deviceAuth(request, env);\n  if (!auth) return unauthorized();", "const auth = {key:'x'};", "device-order auth removed"),
 ("functions/api/device-status.js", "if (!(await deviceAuth(request, env))) return unauthorized();", "", "device-status auth removed"),
 ("functions/api/device-status.js", "return json({ state: stateOf(row) });", "return json({ state: stateOf(row), email: row?.payer_email });", "device-status leaks the e-mail"),
 ("functions/api/device-cancel.js", "!((await deviceAuth(request, env)) || sameOrigin(request))", "false", "device-cancel auth removed"),
 ("functions/api/merch-return.js", 'if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);', "", "merch-return same-origin removed"),
 ("functions/api/merch-capture.js", 'if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);', "", "web capture same-origin removed"),
 ("functions/api/shop-feed.js", 'countries: WORLD.filter((c) => c !== "IT" && !EUROPE.includes(c))', "countries: WORLD", "feed world list overlaps IT/EU"),
 ("functions/api/shop-feed.js", "    designs: Object.entries(DESIGNS)", "    clientId: env.PAYPAL_CLIENT_ID,\n    designs: Object.entries(DESIGNS)", "feed leaks the PayPal client id"),
 ("functions/_lib/merch.js", "return_url: urls.return", "return_url: urls.cancel", "orderBody return url"),
 ("functions/_lib/merch.js", 'const WEB_URLS = { return: "https://toffler.dev/merch/"', 'const WEB_URLS = { return: "https://toffler.dev/merch/x"', "web default return url changed"),
 ("functions/api/device-order.js", "cart = { ...cart, country: PICKUP, shipping: 0, total: cart.subtotal };", "cart = { ...cart, country: PICKUP };", "pickup still charges shipping"),
 ("functions/api/device-order.js", "pickup ? { ...body, country: \"IT\" } : body", "body", "pickup trusts the client's country"),
 ("functions/_lib/merch.js", 'cart.country === PICKUP ? "NO_SHIPPING" : "GET_FROM_FILE"', '"GET_FROM_FILE"', "pickup asks PayPal for an address"),
 ("functions/_lib/merch.js", "if (row.country === PICKUP) return null;", "", "pickup address check not skipped"),
 ("functions/_lib/merch.js", "if (row.country === PICKUP) return null;", "if (row.country === PICKUP || true) return null;", "EVERY order skips the address/country check"),
 ("functions/api/device-order.js", '!REF_RE.test(body.ref)', 'false', "device-chosen ref not validated"),
 ("functions/api/device-order.js", 'if (body.ref !== undefined && (await getByRef(env.MERCH_DB, ref))) return json({ error: "ref_in_use" }, 409);', "", "a duplicate ref surfaces as a 500"),
 ("functions/api/shop-feed.js", "sha256: v.sha256, bytes: v.bytes, w: v.w", "sha256: v.sha256.replace('0','1'), bytes: v.bytes, w: v.w", "feed clip hash differs from the file"),
 ("functions/api/shop-feed.js", "videos: CORE2_VIDEOS.map(", "videos: CORE2_VIDEOS.slice(1).map(", "feed drops a clip"),
 ("functions/api/shop-feed.js", "url: origin + v.path", "url: v.path", "clip url not absolute"),
 ("functions/_lib/merch.js", 'export const PICKUP = "XX";', 'export const PICKUP = "IT";', "pickup marker collides with a real country"),
]
def run():
    return subprocess.run(["node", "--test", *TESTS], capture_output=True, text=True, timeout=180).returncode
if run() != 0: sys.exit("baseline is RED: fix the tests before mutating")
surv = []
for f, old, new, name in M:
    s = open(f).read()
    if s.count(old) != 1: print("NO-MATCH", name, "(matched %d)" % s.count(old)); surv.append(name + " [no match]"); continue
    open(f, "w").write(s.replace(old, new, 1))
    try: killed = run() != 0
    finally: open(f, "w").write(s)
    print(("KILLED  " if killed else "SURVIVED"), name)
    if not killed: surv.append(name)
print(f"{len(M) - len(surv)}/{len(M)} killed; survivors: {surv}")
sys.exit(1 if surv else 0)
