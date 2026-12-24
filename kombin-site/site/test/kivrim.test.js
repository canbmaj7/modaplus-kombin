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

import { acceptsPhoto, storeBot, shoppingBot, sendShopping, canAdd } from '../src/kivrim.js';

test('discover the local shopping server without sending session data or probing other stores', async t => {
  const bot = { mode: 'custom', url: 'http://127.0.0.1:3000/chat' };
  const probe = t.mock.method(globalThis, 'fetch', async () => Response.json({ service: 'kivrim', shopping_v: 1 }));
  assert.equal((await shoppingBot(bot, origin)).url, 'http://127.0.0.1:3010/chat');
  assert.equal(await shoppingBot(bot, 'https://other.invalid'), bot);
  assert.equal(await shoppingBot(null, origin), null);
  assert.equal(probe.mock.callCount(), 1);
  assert.equal(probe.mock.calls[0].arguments[1].body, undefined);
  probe.mock.mockImplementation(async () => Response.json({ service: 'unknown' }));
  assert.equal(await shoppingBot(bot, origin), bot);
});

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

test('shopping text and photos share one session on the validated local endpoint', async t => {
  const bot = { mode: 'custom', url: 'http://127.0.0.1:3010/chat' };
  const result = { status: 'ok', reply: 'Seçtim.', cards: [{ code: 'MP1', priceK: 9000 }] };
  globalThis.location = { origin };
  t.after(() => { delete globalThis.location; });
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(result));
  const context = { user_id: 'u_2', product: 'MP1', product_size: 'S', selected_code: 'MP2' };
  assert.deepEqual(await sendShopping(bot, 'Bunu seç', 'session', context), result);
  const [url, req] = fetch.mock.calls[0].arguments;
  assert.equal(url.href, bot.url);
  assert.deepEqual(JSON.parse(req.body), {
    message: 'Bunu seç', session_id: 'session', user_id: 'u_2',
    context: { shopping_v: 1, product: 'MP1', product_size: 'S', selected_code: 'MP2' },
  });
  const file = new Blob(['image'], { type: 'image/png' });
  assert.deepEqual(await sendShopping(bot, 'Bu bende var', 'session', context, file), result);
  const [photoUrl, photo] = fetch.mock.calls[1].arguments;
  assert.equal(photoUrl.href, bot.url + '/image');
  assert.equal(photo.body, file);
  assert.equal(photo.redirect, 'error');
  assert.equal(photo.credentials, 'omit');
  assert.deepEqual(photo.headers, {
    'X-Kivrim-Session': 'session', 'X-Kivrim-User': 'u_2', 'X-Kivrim-Shopping': '1',
    'X-Kivrim-Query': 'Bu%20bende%20var',
  });
  await assert.rejects(sendShopping(bot, '', 'session', {}, new Blob(['text'])));
  await assert.rejects(sendShopping({ ...bot, url: 'https://other.invalid/chat' }, '', 'session', {}, file));
  assert.equal(fetch.mock.callCount(), 2);
});

test('basket actions require matching store prices and an available, explicit size', () => {
  const product = { code: 'MP1', sizes: ['S', 'M'], soldOut: ['M'], price: 99.95 };
  const card = { code: 'MP1', size: 'S', priceK: 9995 };
  assert.equal(canAdd(card, product), true);
  for (const change of [{ size: 'M' }, { size: 'L' }, { size: null }, { priceK: 9994 }, { code: 'MP2' }]) {
    assert.equal(canAdd({ ...card, ...change }, product), false);
  }
  assert.equal(canAdd(card, undefined), false);
});
