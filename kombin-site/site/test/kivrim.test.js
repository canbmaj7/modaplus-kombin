// Bot cevabındaki durum işareti ve Modi'nin hareket seçimi.
import test from "node:test";
import assert from "node:assert/strict";
import { parseReply, parseStil, ruhSec } from "../src/asistan.js";

const isaret = (o) => `Metin\n[[stil:v2:${JSON.stringify(o)}]]`;

test("parseStil bilinen durumları okur, bozuğu ve bilinmeyeni yok sayar", () => {
  for (const status of ["hello", "clarify", "ok", "no_match", "error"]) assert.equal(parseStil(isaret({ status })).status, status);
  assert.equal(parseStil(isaret({ status: "ok", changed: "MP1" })).changed, "MP1");
  for (const kotu of ["Metin", isaret({ status: "baska" }), isaret({}), "[[stil:v2:{bozuk}]]", '[[stil:v2:{"status":"ok"', '[[stil:v1:{"status":"ok"}]]']) assert.equal(parseStil(kotu), null, kotu);
});

test("işaret müşteriye görünmez", () => assert.equal(parseReply(isaret({ status: "ok", anchor: "MP1" }), new Map()).text, "Metin"));

test("her durumun hareketi", () => {
  const ilk = (stil, actions) => ruhSec(stil, actions)[0];
  assert.equal(ilk({ status: "hello" }), "selam");
  assert.equal(ilk({ status: "clarify" }), "bekle");
  assert.deepEqual(ruhSec({ status: "ok", changed: null }), ["al", 2200, "yerine", 6000]);
  assert.equal(ilk({ status: "ok", changed: "MP1" }), "yerine");
  assert.equal(ilk({ status: "no_match" }), "alma");
  assert.equal(ilk({ status: "error" }), "alma");
  assert.equal(ilk(null, [{ type: "sepet" }]), "al");
  assert.equal(ilk(null, [{ type: "sayfa" }]), "bekle");
});
test("hazır cevap düğmesi: ürün adı görünür, kodlu metin gider, geçersiz metin düğme olmaz", () => {
  const byCode = new Map([["MP1", { name: "Siyah Elbise", price: 699.99 }]]);
  const { text, actions } = parseReply("Seninki mi? [[sor:MP1 bende]] [[sor:<b>x</b>]] [[sor:Evet, olur]]", byCode);
  assert.equal(text, "Seninki mi?");
  assert.deepEqual(actions, [{ type: "sor", metin: "MP1 bende", label: "Bu bende: Siyah Elbise, 699,99 TL" }, { type: "sor", metin: "Evet, olur", label: "Evet, olur" }]);
});

import { acceptsPhoto, storeBot } from '../src/kivrim.js';

const origin = 'http://localhost:5173';

test('only an unconfigured local store defaults to the local bot without credentials', () => {
  const config = { url: '', apiKey: 'unused' };
  assert.deepEqual(storeBot(config, origin), { url: 'http://127.0.0.1:3000/chat', apiKey: '' });
  assert.equal(storeBot(config, 'https://shop.invalid'), config);
  const custom = { url: 'https://other.invalid/chat' };
  assert.equal(storeBot(custom, origin), custom);
});

test('image transport never follows a remote custom or Langflow connection', () => {
  const allowed = url => acceptsPhoto({ mode: 'custom', url }, origin);
  for (const url of ['http://localhost:3000', 'http://127.0.0.1:3000/chat']) assert.ok(allowed(url));
  for (const url of ['https://other.invalid/chat', 'http://localhost:3001', 'http://localhost:3000/other', 'invalid']) assert.ok(!allowed(url));
  assert.equal(acceptsPhoto({ mode: 'run', url: 'http://localhost:3000' }, origin), false);
});
