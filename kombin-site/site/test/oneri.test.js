// Modi'nin önerileri: benzerlik, gezinme geçmişi ve sınırlar gerçek katalogla denenir.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { benzerler, benzerlik, gecmiseEkle, gecmiseGore } from "../src/oneri.js";

const products = JSON.parse(readFileSync(new URL("../public/products.json", import.meta.url)));
const byCode = new Map(products.map((p) => [p.code, p]));
const now = Date.UTC(2026, 11, 24), palto = byCode.get("MP900026"), elbise = byCode.get("MP900054");
const bos = { gecmis: [], favs: [], cart: [] };
const stokta = (p) => p.sizes.some((s) => !p.soldOut.includes(s));

test("geçmiş: tekrar bakılan başa geçer ve sayılır, liste sınırlı kalır", () => {
  let g = gecmiseEkle([], { c: "MP1" }, 1);
  g = gecmiseEkle(gecmiseEkle(g, { c: "MP2" }, 2), { c: "MP1" }, 3);
  assert.deepEqual(g.map((x) => [x.c, x.n, x.t]), [["MP1", 2, 3], ["MP2", 1, 2]]);
  for (let i = 0; i < 60; i++) g = gecmiseEkle(g, { c: `MP9${i}` }, 4);
  assert.equal(g.length, 40);
});
test("benzer ürünler aynı cinsiyetten, stokta ve gerçekten yakın; ürünün kendisi yok", () => {
  const r = benzerler(palto, products, byCode, bos, { now });
  assert.equal(r.length, 4);
  for (const { p, neden } of r) { assert.ok(p !== palto && stokta(p) && p.type === palto.type && ["kadin", "unisex"].includes(p.gender) && neden); }
  assert.equal(benzerlik(palto, products.find((p) => p.gender === "erkek" && p.type === "Mont & Palto") ?? { ...palto, gender: "erkek" }), 0);
});
test("geçmiş yoksa kişisel öneri üretilmez", () => assert.deepEqual(gecmiseGore(products, byCode, bos, { now }), []));
test("ana sayfa önerileri bakılan her parçayı temsil eder, bakılanı tekrar göstermez", () => {
  const gecmis = [{ c: palto.code, t: now, n: 1 }, { c: elbise.code, t: now, n: 1 }, { k: "aksesuar", tip: "Çanta", t: now, n: 1 }];
  const r = gecmiseGore(products, byCode, { ...bos, gecmis }, { now }), tipler = new Set(r.map((x) => x.p.type));
  assert.equal(r.length, 8);
  assert.equal(new Set(r.map((x) => x.p.code)).size, 8);
  assert.ok(tipler.has("Çanta") && tipler.has("Elbise") && tipler.has("Mont & Palto"));
  assert.ok(!r.some((x) => [palto.code, elbise.code].includes(x.p.code)));
  assert.ok(r.some((x) => x.neden === "Baktığın Taba Kruvaze Palto ile aynı tarzda"));
});
test("favori, bir kez bakılandan güçlüdür", () => {
  const r = gecmiseGore(products, byCode, { gecmis: [{ c: palto.code, t: now, n: 1 }], favs: [elbise.code], cart: [] }, { now });
  assert.match(r[0].neden, /^Favorindeki/);
});
