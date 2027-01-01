// Sitemap, canonicals and tee pages stay consistent. Run: node --test tools/seo/test/
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as M from "../../../functions/_lib/merch.js";
import { TEES, page, LD_COUNTRIES } from "../build_tees.mjs";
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
test("tee offers carry the return policy and delivery time that the shipping page states", () => {
  assert.ok(LD_COUNTRIES.length <= 50); for (const c of LD_COUNTRIES) assert.ok(M.WORLD.includes(c), c);
  for (const t of Object.values(TEES)) {
    const h = rd(`merch/${t.slug}.html`), o = JSON.parse(h.match(/id="ld">(.*?)<\/script>/)[1]).offers, r = o.hasMerchantReturnPolicy;
    assert.deepEqual(r, { "@type": "MerchantReturnPolicy", applicableCountry: LD_COUNTRIES,
      returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow", merchantReturnDays: 14,
      returnMethod: "https://schema.org/ReturnByMail", returnFees: "https://schema.org/ReturnFeesCustomerResponsibility" });
    assert.deepEqual(o.shippingDetails.map((s) => s.shippingDestination.addressCountry), LD_COUNTRIES);
    for (const s of o.shippingDetails) {
      const q = (a, b) => ({ "@type": "QuantitativeValue", minValue: a, maxValue: b, unitCode: "DAY" });
      assert.deepEqual(s.deliveryTime, { "@type": "ShippingDeliveryTime", handlingTime: q(0, 1), transitTime: s.shippingDestination.addressCountry === "IT" ? q(2, 5) : q(7, 14) });
    }
    assert.equal(h.match(/href="\/merch\/shipping#returns"/g)?.length, 2, "IT and EN link");
  }
});
test("shipping page: both languages have the same texts, each with a place on the page, and the return terms", () => {
  const s = rd("merch/shipping.html"), T = new Function("return " + s.match(/var T=(\{[\s\S]*?\}\});?\n/)[1])();
  assert.deepEqual(Object.keys(T.it).sort(), Object.keys(T.en).sort());
  for (const k of Object.keys(T.it)) { assert.equal(s.split(`id="${k}"`).length, 2, k); assert.ok(T.it[k] && T.en[k], k); }
  assert.match(s, /<section id="returns">/); assert.match(s, /href="mailto:tofflerdev@proton\.me"/);
  assert.match(T.it.r1, /14 giorni dalla consegna/); assert.match(T.en.r1, /14 days from delivery/);
  assert.match(T.it.mf, /notifico\/notifichiamo/); assert.match(T.en.mf, /hereby give notice/);
  assert.match(T.it.r3, /a tuo carico/); assert.match(T.en.r3, /You pay the return postage/);
  assert.match(T.it.n0, /2-3 giorni lavorativi.*1 a 2 settimane/); assert.match(T.en.n0, /2-3 business days.*1 to 2 weeks/);
});
test("withdrawal: exact legal labels, two steps, linked from every shop page, and no return address", () => {
  const w = rd("merch/withdraw.html"), T = new Function("return " + w.match(/var T=(\{[\s\S]*?\}\});\n/)[1])();
  assert.deepEqual(Object.keys(T.it).sort(), Object.keys(T.en).sort());
  for (const k of [...w.matchAll(/data-t="(\w+)"/g)].map((m) => m[1])) assert.ok(T.it[k] && T.en[k], k);
  assert.equal(T.it.h1, "Recedere dal contratto qui"); assert.equal(T.it.confirm, "Conferma recesso");
  assert.equal(T.en.h1, "Withdraw from contract here"); assert.equal(T.en.confirm, "Confirm withdrawal");
  for (const id of Object.keys(M.DESIGNS)) assert.ok(w.includes(`value="${id}"`), id);
  assert.match(w, /<noscript>.*mailto:/);
  for (const f of ["merch/index.html", "merch/shipping.html", "merch/pay-return.html", ...Object.values(TEES).map((t) => `merch/${t.slug}.html`)]) assert.match(rd(f), /href="\/merch\/withdraw"/, f);
  const shop = rd("merch/index.html"); assert.ok(shop.indexOf('data-t="wdNote"') < shop.indexOf('id="pp-buttons"'), "told before paying");
  assert.equal(shop.split('wd:"').length, 3); assert.match(rd("privacy.html"), /Resend/); assert.match(rd("privacy-en.html"), /Resend/);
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
test("Italian home names Lecce, pairs with the English home, and the Italian pages link to it", () => {
  const it = rd("it/index.html"), en = rd("index.html");
  for (const re of [/<html lang="it"/, /<title>[^<]*Lecce/, /<h1>[^<]*Lecce/, /name="description" content="[^"]*Lecce/]) assert.match(it, re);
  for (const h of [it, en]) {
    assert.match(h, /hreflang="it" href="https:\/\/toffler\.dev\/it\/"/); assert.match(h, /hreflang="en" href="https:\/\/toffler\.dev\/"/);
    assert.match(h, /hreflang="x-default" href="https:\/\/toffler\.dev\/"/);
    JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  }
  for (const f of ["index.html", "studi.html", "it/portfolio.html"]) { assert.match(rd(f), /<a href="\/it\/"/, f); assert.match(rd(f), /Lecce/, f); }
  assert.ok(locs.includes("https://toffler.dev/it/"));
  for (const [, p] of it.matchAll(/href="(\/[^"#]*)"/g)) assert.ok(existsSync(new URL(p === "/" ? "index.html" : file(p.slice(1)), root)), p);
  // no street address or tax code is public yet: the operator has not decided
  for (const h of [it, en]) assert.doesNotMatch(h, /streetAddress|PostalAddress|LocalBusiness|[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]/);
});
