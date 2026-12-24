// BIGFATTY offer: structure, bilingual parity, price/date consistency, deploy gate.
// Run: node --test tools/bigfatty/test/
const test=require("node:test"),assert=require("node:assert"),fs=require("fs"),path=require("path");
const root=path.join(__dirname,"..","..","..");
const rd=f=>fs.readFileSync(path.join(root,f),"utf8");
const shop=rd("merch/index.html"),terms=rd("merch/bigfatty-terms.html"),sitemap=rd("sitemap.xml");
const strip=h=>h.replace(/<!--[\s\S]*?-->/g,"").replace(/\/\*[\s\S]*?\*\//g,"");
const sec=id=>{const m=terms.match(new RegExp('<section lang="'+id+'" id="'+id+'">([\\s\\S]*?)</section>'));assert.ok(m,"section "+id);return m[1]};
const it=sec("it"),en=sec("en");
const count=(s,r)=>(s.match(r)||[]).length;

test("shop: third video box + banner + link to terms",()=>{
  const c=strip(shop);
  assert.match(c,/id="v-3"[^>]*data-v/);
  assert.match(c,/src="video\/toffler_promo3\.mp4"/);
  assert.match(c,/id="bigfatty"/);
  assert.match(c,/href="\/merch\/bigfatty-terms"/);
  assert.match(c,/&#9733;/); // the big star
  assert.ok(c.indexOf('id="v-3"')>c.indexOf('id="cart"'),"v-3 sits at the end of the page, after the cart");
  assert.ok(c.indexOf('id="bigfatty"')>c.indexOf('id="v-3"'),"banner sits under the video box");
});
test("shop: media files exist and are real",()=>{
  for(const f of ["toffler_promo3.mp4","toffler_promo3_poster.jpg"]) assert.ok(fs.statSync(path.join(root,"merch/video",f)).size>20000,f);
});
test("shop: nav has the BIGFATTY entry and both languages carry the strings",()=>{
  const c=strip(shop);
  assert.match(c,/\["v-3","bf"\]/);
  assert.strictEqual(count(c,/navBig:"/g),2);assert.strictEqual(count(c,/bfDesc:"/g),2);assert.strictEqual(count(c,/bfTerms:"/g),2);
});
test("shop banner discloses price, tee condition and end date in IT and EN",()=>{
  const m=[...shop.matchAll(/bfDesc:"((?:[^"\\]|\\.)*)"/g)].map(x=>x[1]);
  assert.strictEqual(m.length,2);
  for(const d of m){assert.match(d,/1[.,]000/);assert.match(d,/500/);assert.match(d,/40/);assert.match(d,/2027/)}
  assert.match(m[0],/maglia/);assert.match(m[1],/tee/);
});
test("terms: IT and EN have identical structure",()=>{
  for(const t of ["<h2>","<li>","<tr>","<th>","<a href"]) assert.strictEqual(count(it,new RegExp(t,"g")),count(en,new RegExp(t,"g")),t);
});
test("terms: every term the operator decided is present in both languages",()=>{
  for(const s of [it,en]){
    assert.match(s,/BIGFATTY/);assert.match(s,/€1[.,]000/);assert.match(s,/€500/);
    assert.match(s,/40 (giorni|days)/);assert.match(s,/31 (dicembre|December) 2027/);assert.match(s,/23:59/);assert.match(s,/CET/);
    assert.match(s,/tofflerdev@proton\.me/);assert.match(s,/forfett|flat-rate/i);assert.match(s,/14/);
    assert.match(s,/personal deal|accordo personale/);
    assert.match(s,/R&amp;D|R&amp;S/);
  }
  assert.match(it,/almeno <b>una maglia<\/b>/);assert.match(en,/at least <b>one tee<\/b>/);
});
test("terms: currency table rows are consistent (-50%) and EUR first",()=>{
  const rows=[...it.matchAll(/<tr><td>([A-Z]{3})<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)];
  assert.ok(rows.length>=8);assert.strictEqual(rows[0][1],"EUR");
  const num=x=>Number(x.replace(/[^0-9]/g,""));
  for(const r of rows.slice(1)){const a=num(r[2]),b=num(r[3]);assert.ok(Math.abs(a/2-b)<=1,r[1]+" "+a+"/"+b)}
});
test("terms: links resolve to files in the repo",()=>{
  for(const h of ["/merch/","/privacy","/privacy-en"]){const f=h.endsWith("/")?h+"index.html":h+".html";assert.ok(fs.existsSync(path.join(root,f)),f)}
  assert.match(sitemap,/<loc>https:\/\/toffler\.dev\/merch\/bigfatty-terms<\/loc>/);
});
test("DEPLOY GATE: no unfilled placeholders; seller identity is disclosed privately before payment",()=>{
  assert.doesNotMatch(terms,/\[[A-Z ]{4,}\]/,"unfilled placeholder");
  assert.match(it,/in privato[\s\S]*prima di qualsiasi pagamento/);assert.match(en,/privately[\s\S]*before any payment/);
});
test("shipping page defines every CSS variable it uses (:root fix)",()=>{
  const s=rd("merch/shipping.html"),root=(s.match(/:root\{([^}]*)\}/)||[])[1]||"";
  for(const v of new Set([...s.matchAll(/var\(--([a-z-]+)/g)].map(m=>m[1]))) assert.match(root,new RegExp("--"+v+":"),v);
});
test("no secrets or stray tokens",()=>{
  assert.doesNotMatch(terms+shop,/sk-ant-|BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20}/);
});
test("IT and EN carry the same numbers in the same order (prices, days, dates)",()=>{
  const nums=x=>(x.replace(/<tr>[\s\S]*?<\/tr>/g,"").replace(/<[^>]+>/g," ").match(/\d[\d.,:]*/g)||[]).map(n=>n.replace(/[.,]/g,"")).filter(n=>n.length>1);
  assert.deepStrictEqual(nums(it).filter(n=>!/^\d$/.test(n)).sort(),nums(en).filter(n=>!/^\d$/.test(n)).sort());
});
test("EN currency rows equal IT rows (digits only)",()=>{
  const rows=x=>[...x.matchAll(/<tr><td>([A-Z]{3})<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)].map(m=>[m[1],m[2].replace(/\D/g,""),m[3].replace(/\D/g,"")].join(":"));
  assert.deepStrictEqual(rows(it),rows(en));assert.ok(rows(en).length>=8);
});
test("no dead ODR reference; invoice per payment; terms never cached stale",()=>{
  assert.doesNotMatch(terms,/ODR/);assert.match(it,/a ogni pagamento/);assert.match(en,/with each payment/);
  assert.match(rd("_headers"),/\/merch\/bigfatty-terms\.html\s*\n\s*Cache-Control: no-cache/);
});
test("banner says 40 days FROM THE START in both languages",()=>{
  assert.match(shop,/40 giorni dall\\'avvio/);assert.match(shop,/40 days from the start/);
});
test("launch-offer wording: no 'list price' reference claim anywhere; 2028 standard price stated in both languages",()=>{
  const all=terms+shop;
  assert.doesNotMatch(all,/list price|prezzo di listino|Listino/i);
  assert.match(it,/1° gennaio 2028/);assert.match(en,/1 January 2028/);
  for(const d of [...shop.matchAll(/bfDesc:"((?:[^"\\]|\\.)*)"/g)].map(x=>x[1])){assert.match(d,/2028/);assert.match(d,/1[.,]000/)}
  assert.match(terms,/launch offer/);assert.match(it,/offerta di lancio/);
});
test("cart: BIGFATTY code box exists, is wired to the order, and never touches the price",()=>{
  const c=strip(shop);
  for(const id of ["promo","codeBtn","codeMsg","codeBox"]) assert.match(c,new RegExp('id="'+id+'"'));
  assert.ok(c.indexOf('id="codeBox"')<c.indexOf('id="pp-buttons"'),"code box sits above the PayPal buttons");
  assert.match(c,/\/api\/merch-code/);
  assert.match(c,/body:JSON\.stringify\(\{items:cart,country:country,code:promo\|\|\(\$\("promo"\)\.value\.trim\(\)\|\|undefined\)\}\)/);
  assert.match(c,/maxlength="24"/);
  assert.doesNotMatch(c,/PRICE\s*=\s*PRICE\s*\*/);                       // no client-side discount maths
  for(const k of ["codeLabel","codeApply","codeOk","codeBad","codeExpired","codeNet","thanksCode"]) assert.strictEqual(count(c,new RegExp("\\b"+k+':"',"g")),2,k+" in IT and EN");
  assert.strictEqual(count(c,/bad_code:"/g),2);assert.strictEqual(count(c,/code_expired:"/g),2);
  assert.match(c,/thanksCode/);assert.match(c,/tofflerdev@proton\.me/);
});
