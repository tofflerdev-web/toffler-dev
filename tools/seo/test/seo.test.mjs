// Sitemap, canonicals and tee pages stay consistent. Run: node --test tools/seo/test/
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as M from "../../../functions/_lib/merch.js";
import { TEES, page } from "../build_tees.mjs";
import { render } from "../build_portfolio_it.mjs";
const root = new URL("../../../", import.meta.url);
const rd = (f) => readFileSync(new URL(f, root), "utf8");
const locs = [...rd("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const file = (p) => (p === "" || p.endsWith("/") ? p + "index.html" : p + ".html");

test("every sitemap URL is a real, indexable page whose canonical is that exact URL", () => {
  assert.ok(locs.length >= 17); assert.equal(new Set(locs).size, locs.length);
  for (const u of locs) {
    assert.ok(!u.endsWith(".html"), u + " would redirect");
    const f = file(u.replace("https://toffler.dev/", "")); assert.ok(existsSync(new URL(f, root)), f);
    const h = rd(f); assert.doesNotMatch(h, /name="robots" content="[^"]*noindex/, f);
    assert.equal(h.match(/rel="canonical" href="([^"]+)"/)?.[1], u, f);
    const og = h.match(/property="og:url" content="([^"]+)"/); if (og) assert.equal(og[1], u, f);
  }
});
test("privacy hreflang pair is reciprocal and extensionless", () => {
  for (const f of ["privacy.html", "privacy-en.html"]) {
    assert.match(rd(f), /hreflang="it" href="https:\/\/toffler\.dev\/privacy"/); assert.match(rd(f), /hreflang="en" href="https:\/\/toffler\.dev\/privacy-en"/);
  }
});
test("each design has an up-to-date page, sitemap entry and matching offer", () => {
  assert.deepEqual(Object.keys(TEES), Object.keys(M.DESIGNS));
  const shop = rd("merch/index.html");
  for (const [id, t] of Object.entries(TEES)) {
    const h = rd(`merch/${t.slug}.html`);
    assert.equal(h, page(id), "stale: run node tools/seo/build_tees.mjs");
    assert.ok(locs.includes(`https://toffler.dev/merch/${t.slug}`));
    const ld = JSON.parse(h.match(/<script type="application\/ld\+json" id="ld">(.*?)<\/script>/)[1]);
    assert.equal(ld.offers.price, M.euro(M.PRICE_CENTS)); assert.equal(ld.offers.priceCurrency, "EUR");
    for (const s of ld.offers.shippingDetails) assert.equal(s.shippingRate.value, M.euro(M.shippingCents(s.shippingDestination.addressCountry, M.PRICE_CENTS)));
    assert.ok(h.includes(`href="/merch/#p-${id}"`));
    assert.ok(shop.includes(`url:"/merch/${t.slug}"`)); assert.ok(shop.includes(`<h2><a href="/merch/${t.slug}">`), "static card");
    assert.ok(statSync(new URL(`merch/img/tee${t.n}-og.jpg`, root)).size > 20000);
  }
});
test("shop has its Italian heading and intro without JavaScript", () => {
  const s = rd("merch/index.html"), it = s.slice(s.indexOf("    it:{title:"));
  assert.equal(s.match(/<h1 data-t="title">([^<]*)</)[1], it.match(/title:"([^"]*)"/)[1]);
  assert.equal(s.match(/data-t="sub">([^<]*)</)[1], it.match(/sub:"([^"]*)"/)[1]);
});
test("homepage keeps the printed QR handling and names what we do", () => {
  const h = rd("index.html"); assert.match(h, /utm_source"\)==="card"/);
  assert.match(h, /<title>[^<]*websites and AI assistants/); assert.match(h, /<h1[^>]*>websites and ai assistants/); assert.match(h, /class="dominance">dominance/);
});
test("shop: tee links open in a new tab (the cart is in memory) and the late scroll yields to the visitor", () => {
  const s = rd("merch/index.html").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(s, /pl\.href=p\.url;pl\.target="_blank";pl\.rel="noopener"/);
  assert.match(s, /refresh\(\)\.then\(function\(\)\{if\(!moved\)toHash\(\)\}\)/);
});
test("Italian portfolio is up to date, fully translated and paired with the English one", () => {
  const it = rd("it/portfolio.html"), en = rd("portfolio/index.html");
  assert.equal(it, render(), "stale: run node tools/seo/build_portfolio_it.mjs");
  for (const h of [it, en]) {
    assert.match(h, /hreflang="it" href="https:\/\/toffler\.dev\/it\/portfolio"/); assert.match(h, /hreflang="en" href="https:\/\/toffler\.dev\/portfolio\/"/);
  }
  assert.match(it, /<html lang="it">/); assert.match(it, /class="lang" href="\/portfolio\/"/); assert.match(en, /class="lang" href="\/it\/portfolio"/);
  assert.ok(locs.includes("https://toffler.dev/it/portfolio"));
  const imgs = [...it.matchAll(/"(\/portfolio\/img\/[^"]+)"/g)].map((m) => m[1]); assert.ok(imgs.length >= 12);
  for (const i of imgs) assert.ok(existsSync(new URL("." + i, root)), i);
  assert.doesNotMatch(it, /"img\//);
});
