// Veri katmanını ve system rules gövdelerini sınar: olaylar belgelenmiş şemaya göre, kurallar siteye gömülü Insider ile.
// Gerçek ins.js yerine geçmez; canlı hesapta doğrulama adımları insider/README.md'de.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { pageEntries, toProduct, toItem, toCart, toUser } from "../src/insider.js";
import { fromApi, switchUser } from "../src/oturum.js";
import { createInsider } from "../src/insider-demo.js";
import { kuponHesapla } from "../src/kupon.js";

const products = JSON.parse(readFileSync(new URL("../public/products.json", import.meta.url)));
const ctx = { origin: "https://shop.test", cats: { kadin: "Kadın", erkek: "Erkek", cocuk: "Çocuk", aksesuar: "Ayakkabı & Aksesuar" } };
const dir = new URL("../insider/system-rules/", import.meta.url);
const bodies = Object.fromEntries(readdirSync(dir).map((f) => [f.replace(".js", ""), readFileSync(new URL(f, dir), "utf8")]));

const BASE = { id: "string", name: "string", taxonomy: "array", unit_price: "number", unit_sale_price: "number", product_image_url: "string", url: "string" };
const OPT = { custom: "object", stock: "number", color: "string", size: "string", groupcode: "string" };
const USER = { uuid: "string", email: "string", name: "string", surname: "string", phone_number: "string", language: "string", email_optin: "boolean", sms_optin: "boolean", gdpr_optin: "boolean" };
const is = (v, t) => (t === "array" ? Array.isArray(v) : typeof v === t);
function check(v, req, opt = {}) {
  for (const [k, t] of Object.entries(req)) assert.ok(is(v[k], t), `${k}: ${t} bekleniyor, gelen ${v[k]}`);
  for (const k of Object.keys(v)) {
    const t = req[k] ?? opt[k];
    assert.ok(t, `bilinmeyen alan ${k}`);
    assert.ok(is(v[k], t), `${k}: ${t} bekleniyor`);
  }
}

function run(entries) {
  const io = {};
  const item = (i) => check(i, { ...BASE, quantity: "number" }, OPT);
  const on = {
    currency: (v) => { assert.match(v, /^[A-Z]{3}$/); (io.basket ??= {}).currency = v; },
    user: (v) => { check(v, {}, USER); io.user = v; },
    home: () => { io.page = { type: "Home" }; },
    category: (v) => { check(v, { breadcrumb: "array" }, { products: "array" }); io.page = { type: "Category", breadcrumb: v.breadcrumb }; io.listing = { items: v.products }; },
    product: (v) => { check(v, BASE, OPT); io.page = { type: "Product" }; io.product = v; },
    other: (v) => { check(v, {}, { name: "string", custom: "object" }); io.page = { type: "Other", ...v }; },
    cart: (v) => { check(v, { total: "number", items: "array" }, { shipping_cost: "number" }); v.items.forEach(item); io.page = { type: "Cart" }; Object.assign(io.basket ??= {}, { total: v.total, shipping_cost: v.shipping_cost, line_items: v.items }); },
    purchase: (v) => { check(v, { order_id: "string", total: "number", items: "array" }, { shipping_cost: "number" }); v.items.forEach(item); io.page = { type: "Confirmation" }; io.transaction = v; },
    init: () => {},
  };
  for (const e of entries) { assert.ok(on[e.type], `bilinmeyen tip ${e.type}`); on[e.type](e.value); }
  // Kurallar sitede çalışan gömülü Insider üzerinden sınanır.
  return createInsider(bodies, { InsiderQueue: entries, location: { href: "https://shop.test/" } }).systemRules.call;
}
const p = products.find((x) => x.oldPrice);
const cart = toCart([{ p, size: p.sizes[0], qty: 2 }], ctx);
const empty = toCart([], ctx);
const PAGES = {
  isOnMainPage: { type: "home" },
  isOnCategoryPage: { type: "category", value: { breadcrumb: ["Kadın", "Elbise"], products: products.slice(0, 5).map((x) => toProduct(x, ctx)) } },
  isOnProductPage: { type: "product", value: toProduct(p, ctx) },
  isOnCartPage: { type: "cart" },
  isOnAfterPaymentPage: { type: "purchase", value: { order_id: "MPW-1", ...cart } },
  isOnWishlistPage: { type: "other", value: { name: "Wishlist" } },
};

for (const [rule, page] of Object.entries(PAGES)) {
  test(`${rule} yalnızca kendi sayfasında true`, () => {
    const entries = pageEntries({ page, user: null, cart });
    assert.equal(entries.at(-1).type, "init");
    const call = run(entries);
    for (const other of Object.keys(PAGES)) assert.equal(call(other), other === rule, other);
  });
}
test("bütün kurallar her sayfada hatasız çalışır", () => {
  for (const page of Object.values(PAGES)) {
    const call = run(pageEntries({ page, user: null, cart }));
    for (const f of readdirSync(dir)) assert.notEqual(call(f.replace(".js", "")), undefined, f);
  }
});
test("ürün kimliği ürün, sepet ve siparişte aynı; kategoriler listeyle uyumlu", () => {
  const product = run(pageEntries({ page: PAGES.isOnProductPage, cart }))("getCurrentProduct");
  assert.equal(product.id, p.code);
  assert.equal(product.price, p.price);
  assert.equal(product.originalPrice, p.oldPrice);
  for (const page of [PAGES.isOnCartPage, PAGES.isOnAfterPaymentPage]) {
    const call = run(pageEntries({ page, cart }));
    assert.equal(call("getPaidProducts")[0].id, p.code);
    assert.equal(call("getCartCount"), 2);
    assert.equal(Math.round(call("getTotalCartAmount") * 100), Math.round(p.price * 200));
  }
  assert.deepEqual(product.cats, [ctx.cats[p.category], p.type]);
});
test("oturum, para birimi, arama ve sipariş no", () => {
  const user = { email: "a@b.co", name: "A", surname: "B", phone: "+905550000000", emailOptin: true };
  const call = run(pageEntries({ page: PAGES.isOnAfterPaymentPage, user, cart }));
  assert.equal(call("isUserLoggedIn"), true);
  assert.equal(run(pageEntries({ page: PAGES.isOnMainPage, cart }))("isUserLoggedIn"), false);
  assert.equal(call("getCurrency"), "TRY");
  assert.equal(call("getLang"), "tr_TR");
  assert.equal(call("getOrderId"), "MPW-1");
  assert.equal(run(pageEntries({ page: { type: "other", value: { name: "Search", custom: { search_query: "mont" } } }, cart }))("getSearchKeyWords"), "mont");
});
test("demo kullanıcı: kimlik Insider'a geçer, önceki sepet taşınmaz", () => {
  const u = fromApi({ user_id: "u_1001", name: "A", surname: "B", email: "a@example.com", email_optin: true });
  assert.equal(toUser(u).uuid, "u_1001");
  assert.equal(toUser({ email: "a@example.com" }).uuid, undefined);
  assert.equal(run(pageEntries({ page: PAGES.isOnMainPage, user: u, cart }))("isUserLoggedIn"), true);
  assert.deepEqual(switchUser(u), { user: u, cart: [], favs: [], coupon: {}, orders: [] });
  assert.deepEqual(switchUser(null).user, {});
});
test("kargo: 1.000 TL ve üzeri ücretsiz, boş sepet 0", () => {
  const at = (price) => toCart([{ p: { ...p, price }, size: "M", qty: 1 }], ctx).shipping_cost;
  assert.deepEqual([at(999.99), at(1000), empty.total], [59.99, 0, 0]);
});
test("katalog: kodlar tekil, alanlar geçerli, görseller var", () => {
  assert.equal(new Set(products.map((x) => x.code)).size, products.length);
  for (const x of products) {
    check(toItem(x, x.sizes[0], 1, ctx), { ...BASE, quantity: "number" }, OPT);
    assert.ok(ctx.cats[x.category], x.code);
    assert.ok(!x.oldPrice || x.oldPrice > x.price, x.code);
    assert.ok(x.soldOut.every((s) => x.sizes.includes(s)), x.code);
    assert.ok(existsSync(new URL(`../public${x.image}`, import.meta.url)), x.image);
  }
});
test("kuponlar asistandaki koşullarla aynı hesaplanır", () => {
  const bugun = new Date(2026, 11, 20);
  const k = (kod, tutar, o) => kuponHesapla(kod, tutar, { bugun, ...o });
  assert.equal(k("yilsonu20", 1000).indirim, 200);
  assert.match(k("YILSONU20", 999.99).hata, /en az 1\.000,00 TL/);
  assert.equal(k(" hoşgeldin100".replace("ş", "s"), 750).indirim, 100);
  assert.match(k("HOSGELDIN100", 750, { ilkSiparis: false }).hata, /ilk sipariş/);
  assert.equal(k("gonlunuze10", 5000).indirim, 250);
  assert.match(k("YILBASI15", 5000).hata, /26\.12\.2026/);
  assert.equal(k("YILBASI15", 5000, { bugun: new Date(2026, 11, 31) }).indirim, 300);
  assert.match(k("KASIM25", 5000).hata, /doldu/);
  assert.match(k("YOK", 5000).hata, /tanımlı değil/);
  const c = toCart([{ p: { ...p, price: 1000 }, size: "M", qty: 1 }], ctx, 200);
  assert.deepEqual([c.total, c.shipping_cost], [800, 0]);
});
test("gömülü Insider: canlı push, sepet ekle/çıkar ve sayfa geçişi", () => {
  const win = { location: { href: "https://shop.test/" } };
  const { systemRules: r } = createInsider(bodies, win);
  const q = win.InsiderQueue;
  q.push(...pageEntries({ page: PAGES.isOnProductPage, cart: empty }));
  assert.equal(r.isOnProductPage(), true);
  assert.equal(r.getCartCount(), 0);
  q.push({ type: "add_to_cart", value: toItem(p, "M", 2, ctx) });
  assert.equal(r.getCartCount(), 2);
  assert.equal(r.getPaidProducts()[0].id, p.code);
  q.push({ type: "remove_from_cart", value: toItem(p, "M", 2, ctx) });
  assert.equal(r.getCartCount(), 0);
  assert.equal(r.getTotalCartAmount(), 0);
  q.push(...pageEntries({ page: PAGES.isOnMainPage, cart: empty }));
  assert.equal(r.isOnProductPage(), false);
  assert.equal(r.call("olmayanKural", "x"), "x");
});
