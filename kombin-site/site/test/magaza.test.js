import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { searchProducts } from "../src/arama.js";
import { orderStep, sizeTable } from "../src/bilgi.js";

const products = JSON.parse(readFileSync(new URL("../public/products.json", import.meta.url)));
const find = (q) => searchProducts(products, q);
const types = (q) => [...new Set(find(q).list.map((p) => p.type))].sort();

test("arama tip adını kategori adıyla karıştırmaz", () => {
  assert.deepEqual(types("ayakkabı"), ["Ayakkabı", "Bot"]);
  assert.deepEqual(types("AYAKKABILAR"), ["Ayakkabı", "Bot"]);
  assert.ok(!types("şort").includes("Tişört"));
});
test("arama ek, eş anlam ve yazım hatasını tanır", () => {
  assert.deepEqual(types("kol saati"), ["Saat"]);
  assert.equal(find("kazak").approximate, false);
  assert.equal(find("kazk").approximate, true);
  assert.ok(types("kazk").includes("Kazak"));
  assert.ok(find("erkek mont").list.every((p) => p.gender === "erkek" || p.category === "erkek"));
  assert.equal(find(products[0].code.slice(2)).list[0].code, products[0].code);
  assert.equal(find("").list.length, 0);
  assert.equal(find("zzzzqq").list.length, 0);
});
test("arama 20.000 üründe akıcı kalır", () => {
  find("elbise"); // dizin ilk aramada kurulur
  const t = performance.now();
  for (const q of ["siyah elbise", "kazk", "nike spor ayakkabı"]) assert.ok(find(q).list.length, q);
  assert.ok(performance.now() - t < 1000);
});
test("her rengin renk örneği var", () => {
  const src = readFileSync(new URL("../src/store.js", import.meta.url), "utf8");
  assert.deepEqual([...new Set(products.map((p) => p.color))].filter((c) => !src.includes(`"${c}": "`)), []);
});
test("beden tablosu yalnızca uygun ürünlerde", () => {
  for (const p of products) {
    const t = sizeTable(p);
    if (t) assert.equal(t.rows.length, p.sizes.length, p.code);
    if (p.category === "aksesuar") assert.equal(t, null, p.code);
  }
  assert.equal(sizeTable(products.find((p) => p.type === "Jean" && p.category === "erkek")).olcu, "Bel (cm)");
});
test("form alanı adı formun kendi özelliklerini gölgelemez", () => {
  const src = readFileSync(new URL("../src/store.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /<(?:input|select|textarea)[^>]* name="(?:id|action|method|submit|elements|dataset|target)"/);
});
test("demo sipariş durumu", () => {
  const day = 864e5;
  assert.deepEqual([0.5, 2, 5].map((d) => orderStep(0, d * day)), [0, 1, 2]);
});
