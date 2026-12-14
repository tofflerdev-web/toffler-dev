# Core2 POS (TDEV SHOP) - backend contract
Added 2026-12-14 on branch `core2-shop`. Additive only: the web checkout (`merch-order`, `merch-webhook`, `merch/index.html`)
is untouched; `merch-capture.js` is now a thin wrapper around `functions/_lib/capture.js` (the money logic, moved verbatim).

| Endpoint | Auth | What |
|---|---|---|
| `GET  /api/shop-feed` | public | designs + device JPEG urls (sha256), price, shipping rules + countries, live stock |
| `POST /api/device-order` `{items:[{design,size,qty}],country[,ref]}` or `{items,pickup:true[,ref]}` (optional `ref` = a lowercase uuid the DEVICE chose: it becomes the order ref, so a lost reply can still be cancelled by that ref; an existing ref -> 409 `ref_in_use`, malformed -> 400 `bad_ref`) | `X-Device-Token` | validates + holds pieces (own per-device limit of 3), creates the PayPal order, returns `{ref, approveUrl, qty, subtotal, shipping, total, expiresAt, ttlSec}` (`ttlSec` = seconds the hold lives: the Core2 has no wall clock) - `approveUrl` is PayPal's `payer-action` link, shown as a QR |
| `GET  /api/device-status?ref=<uuid>[&settle=1]` | `X-Device-Token` | `{state}`: waiting / confirming / paid / expired / refunded / unknown. `settle=1` also settles a buyer who approved but never came back (it captures ONLY an APPROVED order) |
| `POST /api/device-cancel` `{ref}` | token OR same-origin | reserved -> released only; never touches paid/capturing |
| `POST /api/merch-return` `{ref}` | same-origin | used by `/merch/pay-return` (merch/pay-return.html; Cloudflare 308-redirects the .html form, so the return URL and the header rule use the extensionless path) (the page PayPal sends the buyer back to) |

Flow: device-order -> QR -> buyer approves in PayPal (address collected there) -> PayPal redirects to `/merch/pay-return?ref=` ->
page POSTs `/api/merch-return` -> capture (same checks as the web: exact amount, EUR, buyer address country == the country picked on the device) ->
device polls `device-status` (every ~2 s, `settle=1` every 5th poll). The PayPal webhook stays as the safety net.
If the buyer's PayPal address country differs from the one chosen on the device nothing is charged: the page and `settle` report `why: country_mismatch`.

Secret to set (Pages production, TYPE = secret_text, not plain_text): `DEVICE_TOKEN` (>= 24 chars; unset = every device endpoint answers 401).
Generate on the Pi: `python3 -c "import secrets;print(secrets.token_urlsafe(32))"`. It goes on the Core2's SD card only (`/olympus/tdev.cfg`), never in git.
Rotate: set a new secret value, `putcfg` the new card file. Revoke at once: delete the secret.

Assets: `python3 tools/core2/build_assets.py` rebuilds `merch/core2/img/*.jpg` (baseline JPEG, mock 178x200, print 180x180) + `functions/_lib/core2-assets.js`.
Adding a design = add it to `DESIGNS` (merch.js), `PRODUCTS` (merch/index.html) and `DESIGNS` in build_assets.py; the drift test fails until all agree.

Tests: `node --test functions/_lib/test/merch.test.js functions/_lib/test/device.test.js` (44). Mutation-checked with `tools/core2/mutation_check.py`: 30 mutants (auth, cancel, settle, capture amount/status/claim, the settle race, pickup, leaks).

## Rollback
Not yet deployed. Before any deploy, note the current production deployment id; rollback = `npx wrangler rollback <id>` (or revert the merge commit
with `git -C <repo> revert -m 1 <sha>`). The new endpoints are additive, so removing them cannot affect the web shop.

### In-person sales (pickup, 2026-12-14, operator decision: no shipping)
`pickup:true` = the seller hands the tee over: shipping 0, `shipping_preference NO_SHIPPING`, no address check, the client's country is ignored. The order row stores country `XX` (= hand delivery; the web checkout can never produce it). Amount, EUR, the 35 cap and the exact-capture checks are unchanged. The buyer's name/e-mail still come from PayPal's payer data so the seller knows who to give it to. Trade-off to know: PayPal Seller Protection needs a shipping address, so a no-address sale is not covered by it.

## Device contract (what the Core2 firmware MUST do)
- Poll `device-status` every ~2 s; add `&settle=1` on every 5th poll. A phone that approved but never came back is settled by that poll.
- On timeout, BACK, a new sale, or leaving the pay screen: **call `device-cancel` first and treat the `state` in ITS response as the truth.**
  A hold that merely lapsed stays `reserved` in D1; a buyer who approves late would still be captured while the POS had shown "expired".
  `device-cancel` only releases a `reserved` order, so if the answer is `paid` or `confirming`, the sale happened: show THANK YOU, not "expired".
- Never show a name, address or e-mail: the API does not return any. `state` is the only thing the device learns.
- Show the buyer's decision plainly: `why: country_mismatch` in a `settle` answer = nothing was charged, redo the order with the right country.
- Use `approveUrl` exactly as returned (PayPal `payer-action` link, https, *.paypal.com): it is the QR content.

## Mutation check
`python3 tools/core2/mutation_check.py` (from the repo root; it edits sources IN PLACE and restores them, so never build while it runs).

## Promo clips (TDV1)
`GET /api/shop-feed` also lists `videos:[{id,name,url,sha256,bytes,w,h,fps,frames,lengthMs,rate}]` (additive: feed `v` stays 1). The files are `merch/core2/vid/<id>.tdv`,
built from `merch/video/*.mp4` by `python3 tools/core2/build_videos.py` (needs ffmpeg): 320x180 baseline JPEG frames at 15 fps (q10) + 16 kHz mono s16 PCM, ~1.4 / 1.8 MB.
Container (little-endian): `"TDV1" | u16 w | u16 h | u16 fps | u16 nframes | u32 audioRate | u32 audioBytes | u32 frameSize[nframes] | frames | audio`.
The Core2 downloads a clip the first time it is opened, checks sha256 + size against the feed, caches it on its SD card and plays it from PSRAM; a re-encoded clip has a new
hash and is fetched again by itself. `_headers`: `/merch/core2/vid/*` is served as octet-stream with a 5-minute cache. Rollback: `git revert` the merge (the Core2 then sees no
`videos` list and simply hides the video button).
