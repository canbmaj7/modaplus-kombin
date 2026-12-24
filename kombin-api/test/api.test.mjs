import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { createApi, parseKeys } from "../src/api.mjs";
import { loadData, parseCsv } from "../src/veri.mjs";

const DATA = new URL("../../data/", import.meta.url);
const data = loadData(DATA);
const servers = [];
const listen = async (options) => { const s = createServer(createApi({ ...data, ...options })); servers.push(s); await new Promise((r) => s.listen(0, "127.0.0.1", r)); return `http://127.0.0.1:${s.address().port}/api/v1/`; };
let base;
before(async () => { base = await listen(); });
after(() => servers.forEach((s) => s.close()));
const get = async (path, params = {}) => { const r = await fetch(`${base}${path}?${new URLSearchParams(params)}`); return { status: r.status, headers: r.headers, body: await r.json() }; };
const post = async (path, body) => { const r = await fetch(base + path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const products = async (filter, more) => (await get("catalog/products", { filter, limit: 500, ...more })).body;

test("CSV: tırnak, virgül ve satır sonu", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, ""y""",2\n'), [{ a: 'x, "y"', b: "2" }]);
  assert.deepEqual(parseCsv('a,b\n1,\n,"2\n3"\r\n4,'), [{ a: "1", b: "" }, { a: "", b: "2\n3" }, { a: "4", b: "" }]);
});
test("JSON dosyaları CSV ile aynı veriyi verir", () => {
  const json = (f) => JSON.parse(readFileSync(new URL(f, DATA), "utf8"));
  assert.deepEqual(json("catalog/catalog.json"), data.products);
  assert.deepEqual(json("users/users.json"), data.users);
});
test("her ürünün görseli data/catalog/images içinde", () => {
  const have = new Set(readdirSync(new URL("catalog/images/", DATA)));
  assert.deepEqual(data.products.filter((p) => !have.has(p.image.split("/").pop())).map((p) => p.groupcode), []);
});
test("katalog: tek alan ve adet", async () => {
  const r = await products("[color][=][siyah]", { limit: 10 });
  assert.equal(r.data.length, 10);
  assert.ok(r.total > 1000 && r.data.every((p) => p.color === "Siyah"));
});
test("katalog: birleşik koşul, aralık ve sıralama", async () => {
  const r = await products("[product_type][=][Elbise]*[price][><][500:1000]", { sort: "price:asc" });
  assert.ok(r.data.length > 5 && r.data.every((p, i, a) => p.product_type === "Elbise" && p.price >= 500 && p.price <= 1000 && (!i || a[i - 1].price <= p.price)));
});
test("katalog: veya, değil, içerir, birden çok filter", async () => {
  const r = await products("[color][=][Siyah||Gri]");
  assert.deepEqual([...new Set(r.data.map((p) => p.color))].sort(), ["Gri", "Siyah"]);
  assert.ok((await products("[brand][!=][Nike]*[name][~][ayakkabı]")).data.every((p) => p.brand !== "Nike" && /ayakkabı/i.test(p.name)));
  const q = new URLSearchParams([["filter", "[gender][=][kadın]"], ["filter", "[product_type][=][Mont & Palto]"]]);
  const m = await (await fetch(`${base}catalog/products?${q}`)).json();
  assert.ok(m.total > 0 && m.data.every((p) => p.gender === "kadin" && p.product_type === "Mont & Palto"));
});
test("katalog: stoktaki beden", async () => {
  const r = await products("[product_type][=][Gömlek]*[size_in_stock][=][M]");
  assert.ok(r.total > 0 && r.data.every((p) => p.sizes.some((s) => s.size === "M" && s.in_stock)));
  assert.ok((await products("[in_stock][=][0]")).data.every((p) => !p.sizes.some((s) => s.in_stock)));
});
test("katalog: seçili alanlar, arama, tek ürün, alan değerleri", async () => {
  assert.deepEqual(Object.keys((await products("[color][=][Mavi]", { fields: "groupcode,name", limit: 1 })).data[0]), ["groupcode", "name"]);
  assert.ok((await get("catalog/products", { q: "siyah elbise" })).body.total > 0);
  assert.equal((await get("catalog/products/MP900026")).body.groupcode, "MP900026");
  const v = (await get("catalog/attributes/color/values")).body.data;
  assert.equal(v.find((x) => x.value === "Siyah").count, (await products("[color][=][Siyah]")).total);
});
test("sayfalama örtüşmez", async () => {
  const [a, b] = [await products("", { limit: 3 }), await products("", { limit: 3, offset: 3 })];
  assert.equal(new Set([...a.data, ...b.data].map((p) => p.groupcode)).size, 6);
});
test("tek kullanıcının attribute'ları tipli gelir", async () => {
  const u = (await get("users/u_1001/attributes")).body;
  assert.deepEqual([typeof u.age, typeof u.email_optin, typeof u.city, u.user_id], ["number", "boolean", "string", "u_1001"]);
  assert.deepEqual((await get("users/u_1001/attributes", { fields: "city,age" })).body, { city: u.city, age: u.age });
  assert.equal((await get("users/u_1012/attributes")).body.last_purchase_date, null);
});
test("tek kullanıcının event'leri yeniden eskiye", async () => {
  const r = (await get("users/u_1001/events", { event_name: "purchase,item_added_to_cart", limit: 500 })).body;
  assert.ok(r.total > 10 && r.data.every((e, i, a) => e.user_id === "u_1001" && ["purchase", "item_added_to_cart"].includes(e.event_name) && (!i || a[i - 1].timestamp >= e.timestamp)));
  assert.ok(r.data[0].product_image_url && typeof r.data[0].unit_sale_price === "number");
  const d = (await get("users/u_1006/events", { since: "2026-12-20", until: "2026-12-20", limit: 500 })).body;
  assert.ok(d.total > 0 && d.data.every((e) => e.timestamp.startsWith("2026-12-20")));
  assert.deepEqual((await get("users/u_1012/events")).body.data, []);
  const f = (await get("users/u_1001/events", { event_name: "purchase", filter: "[product_type][=][Pantolon||Gömlek||Çanta||Ayakkabı]" })).body;
  assert.ok(f.total > 0 && f.total <= r.total);
});
test("kullanıcı havuzu: attribute'a göre", async () => {
  const r = (await get("users", { filter: "[city][=][izmir]*[age][>=][30]", limit: 500 })).body;
  assert.ok(r.total > 10 && r.data.every((u) => u.city === "İzmir" && u.age >= 30));
  const son = (await get("users", { filter: "[last_purchase_date][>=][2026-12-15]", sort: "last_purchase_date:desc", limit: 500 })).body.data;
  assert.ok(son.length && son.every((u, i, a) => u.last_purchase_date >= "2026-12-15" && (!i || a[i - 1].last_purchase_date >= u.last_purchase_date)));
  const bos = (await get("users", { filter: "[last_purchase_date][?][0]", limit: 500 })).body, dolu = (await get("users", { filter: "[last_purchase_date][?][1]" })).body;
  assert.equal(bos.total + dolu.total, 1000);
});
test("kullanıcı havuzu: event'e göre, attribute ile birlikte", async () => {
  const r = (await get("users", { event: "purchase", event_filter: "[product_type][=][Elbise]", since: "2026-11-01", filter: "[gender][=][kadin]", fields: "user_id", limit: 500 })).body;
  assert.ok(r.total > 0);
  const e = (await get(`users/${r.data[0].user_id}/events`, { event_name: "purchase", filter: "[product_type][=][Elbise]", since: "2026-11-01" })).body;
  assert.equal(e.total, r.data[0].event_count);
  const cok = (await get("users", { event: "purchase", min_count: 5, limit: 500 })).body;
  assert.ok(cok.total > 0 && cok.data.every((u) => u.event_count >= 5));
});
test("olay sayımı: aynı ürünün farklı bedenleri ve hediye durumu ayrı değerlendirilir", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE events(user_id TEXT, event_name TEXT, ts INTEGER, product_id TEXT, size TEXT, is_gift TEXT);
    INSERT INTO events VALUES ('a','purchase',1,'MP1','38',NULL), ('a','purchase',2,'MP1','39',NULL),
      ('a','purchase',3,'MP1','38','1'), ('b','purchase',4,'MP1','39',NULL), ('b','purchase',5,'MP2','38',NULL)`);
  const url = await listen({ db, users: [{ user_id: 'a' }, { user_id: 'b' }],
    products: [{ groupcode: 'MP1', product_type: 'Ayakkabı' }, { groupcode: 'MP2', product_type: 'Bot' }] });
  const counts = async (...filters) => {
    const q = new URLSearchParams({ event: 'purchase', fields: 'user_id' });
    for (const f of filters) q.append('event_filter', f);
    const response = await fetch(`${url}users?${q}`);
    assert.equal(response.status, 200);
    return (await response.json()).data.map(row => [row.user_id, row.event_count]);
  };
  const shoes = '[product_type][=][ayakkabı]';
  assert.deepEqual(await counts(), [['a', 3], ['b', 2]]);
  assert.deepEqual(await counts(shoes), [['a', 3], ['b', 1]]);
  assert.deepEqual(await counts(shoes, '[size][=][38]*[is_gift][=][0]'), [['a', 1]]);
});
test("profil: seçili attribute ve event'ler tek istekte", async () => {
  const r = await post("user/profile", { identifiers: { uuid: "u_1001" }, attributes: ["city", "age"], events: { start_date: "2026-12-01", wanted: [{ event_name: "purchase", params: ["product_id", "unit_sale_price"] }] } });
  assert.deepEqual([r.status, Object.keys(r.body.attributes), Object.keys(r.body.events)], [200, ["city", "age"], ["purchase"]]);
  assert.ok(r.body.events.purchase.length && r.body.events.purchase.every((e) => e.timestamp >= "2026-12-01" && Object.keys(e).length === 3));
  assert.equal((await post("user/profile", { identifiers: { email: r.body.attributes.email ?? "elif.aydin@example.com" } })).body.attributes.user_id, "u_1001");
  assert.equal((await post("user/profile", { identifiers: { uuid: "yok" } })).status, 404);
  for (const b of ["{", "[]", {}, { identifiers: { uuid: "u_1001" }, attributes: ["boy"] }, { identifiers: { uuid: "u_1001" }, events: { wanted: [null] } }, { identifiers: { uuid: "u_1001" }, events: { start_date: 5 } }]) assert.equal((await post("user/profile", b)).status, 400, JSON.stringify(b));
});
test("hatalı istek sessizce yok sayılmaz", async () => {
  for (const f of ["color=Siyah", "[color][Siyah]", "[renk][=][Siyah]", "[color][>][Siyah]", "[price][=][ucuz]", "[price][><][5]", "[color][=][Siyah]*", "[color][=][]", "[in_stock][=][belki]"]) assert.equal((await get("catalog/products", { filter: f })).status, 400, f);
  for (const p of [{ limit: "0" }, { limit: "501" }, { limit: "abc" }, { sort: "price:yukari" }, { sort: "category" }, { fields: "boy" }, { color: "Siyah" }]) assert.equal((await get("catalog/products", p)).status, 400, JSON.stringify(p));
  for (const p of [{ event: "satin_alma" }, { since: "2026-12-01" }, { event: "purchase", since: "dün" }]) assert.equal((await get("users", p)).status, 400, JSON.stringify(p));
  assert.match((await get("catalog/products", { filter: "[renk][=][Siyah]" })).body.error, /color/);
});
test("bulunamayan 404, yazma 405, CORS açık", async () => {
  for (const p of ["catalog/products/YOK", "users/u_9999/attributes", "users/u_9999/events", "catalog/attributes/yok/values", "catalog/attributes/constructor/values", "yok"]) assert.equal((await get(p)).status, 404, p);
  assert.equal((await fetch(`${base}users`, { method: "POST", body: "{}" })).status, 405);
  const o = await fetch(`${base}users`, { method: "OPTIONS" });
  assert.deepEqual([o.status, o.headers.get("access-control-allow-origin")], [204, "*"]);
  assert.match(o.headers.get("access-control-allow-headers"), /x-api-key/);
});
test("takım anahtarı verilirse zorunlu olur ve istek takım adıyla kaydedilir", async () => {
  const lines = [], url = await listen({ keys: parseKeys("takim1:abc,takim2:def"), log: (l) => lines.push(JSON.parse(l)) });
  assert.equal((await fetch(`${url}users`)).status, 401);
  assert.equal((await fetch(`${url}users`, { headers: { "x-api-key": "yanlis" } })).status, 401);
  assert.equal((await fetch(`${url}health`)).status, 200);
  assert.equal((await fetch(`${url}users/u_1001/events`, { headers: { "x-api-key": "def" } })).status, 200);
  assert.deepEqual(lines.map((l) => [l.team, l.path]), [["takim2", "/api/v1/users/u_1001/events"]]);
});
test("en ağır sorgular 1 saniyenin altında", async () => {
  for (const [p, q] of [["users", { event: "product_detail_page_view", event_filter: "[product_type][=][Elbise]" }], ["catalog/products", { q: "siyah elbise", sort: "price:desc" }], ["catalog/products", { filter: "[description][~][pamuk]" }]]) {
    const t = performance.now();
    assert.equal((await get(p, q)).status, 200);
    assert.ok(performance.now() - t < 1000, `${p} ${Math.round(performance.now() - t)} ms`);
  }
});
