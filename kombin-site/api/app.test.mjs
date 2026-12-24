import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createApi } from "./app.mjs";

const products = JSON.parse(readFileSync(new URL("../site/public/products.json", import.meta.url)));
const p = products.find((x) => x.price >= 1000 && x.soldOut.length), ok = p.sizes.find((s) => !p.soldOut.includes(s));
const buyer = { name: "Deneme", email: "Deneme@Example.com", phone: "+90 555 000 12 34" };

async function start(t, options = {}) {
  let time = new Date(2026, 11, 20, 12).getTime();
  const server = createServer(createApi({ products, now: () => time, ...options }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, body, headers = {}) => {
    const res = await fetch(base + path, body && { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { call, tick: (days) => { time += days * 864e5; } };
}

test("sipariş fiyatı sunucuda hesaplanır ve takip edilir", async (t) => {
  const { call, tick } = await start(t);
  const r = await call("/api/orders", { ...buyer, coupon: "YILSONU20", lines: [{ code: p.code, size: ok, qty: 2, price: 1 }] });
  assert.equal(r.status, 201);
  assert.match(r.body.id, /^MP-\d{8}$/);
  assert.equal(r.body.total, Math.round(p.price * 2 * 0.8 * 100) / 100);
  assert.equal(r.body.email, undefined);
  assert.equal((await call("/api/orders/lookup", { id: r.body.id, phone4: "0000" })).status, 404);
  tick(2);
  assert.equal((await call("/api/orders/lookup", { id: r.body.id.slice(3), phone4: "1234" })).body.status, "Kargoda");
  tick(40);
  assert.equal((await call("/api/orders/lookup", { id: r.body.id, phone4: "1234" })).status, 404);
});
test("tükenen beden, geçersiz istek ve ikinci 'ilk sipariş' kuponu reddedilir", async (t) => {
  const { call } = await start(t);
  const line = { code: p.code, size: ok, qty: 1 };
  assert.equal((await call("/api/orders", { ...buyer, lines: [{ ...line, size: p.soldOut[0] }] })).status, 409);
  for (const bad of [{ lines: [] }, { lines: [{ ...line, qty: 0.5 }] }, { lines: [{ ...line, qty: -1 }] }, { lines: [null] }, { lines: [line], email: "x" }, { lines: [line], phone: "1" }])
    assert.ok([400, 409].includes((await call("/api/orders", { ...buyer, ...bad })).status), JSON.stringify(bad));
  assert.equal((await call("/api/orders", { ...buyer, coupon: "HOSGELDIN100", lines: [line] })).status, 201);
  assert.match((await call("/api/orders", { ...buyer, coupon: "HOSGELDIN100", lines: [line] })).body.error, /ilk sipariş/);
});
test("stok bildirimi yalnızca tükenen bedende", async (t) => {
  const { call } = await start(t);
  assert.equal((await call("/api/alerts", { code: p.code, size: p.soldOut[0], email: "a@b.co" })).status, 201);
  assert.equal((await call("/api/alerts", { code: p.code, size: ok, email: "a@b.co" })).status, 409);
});
test("bilinmeyen adresler ve büyük istek", async (t) => {
  const { call } = await start(t);
  assert.equal((await call("/api/yok")).status, 404);
  assert.equal((await call("/api/constructor")).status, 404);
  assert.equal((await call("/api/orders", { x: "a".repeat(11_000) })).status, 413);
});
