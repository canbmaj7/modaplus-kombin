import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { niyetCoz } from '../intent.mjs';
import { createChatServer } from '../server.mjs';
import { findProducts, productRequest } from './search.mjs';
import { localCatalog } from './demo/catalog.mjs';
import { recommend } from './index.mjs';

const parse = async (message, context = {}) => ({ message, context, intent: await niyetCoz(message, async () => ({}), context) });
const tee = (groupcode, overrides) => ({ groupcode, product_type: 'Tişört', color: 'Siyah', gender: 'erkek', price: 500,
  in_stock: true, sizes: [{ size: 'M', in_stock: true, stock_count: 2 }], ...overrides });

test('text uses taxonomy aliases, exact size, exclusions and integer price ceilings', async () => {
  const request = async message => productRequest(message, (await parse(message)).intent, {});
  const r = await request('Bana M beden siyah erkek t-shirt göster, 1.000 TL altı');
  assert.deepEqual([r.type, r.group, r.color, r.size, r.q, r.maxK], ['Tişört', 'erkek', 'siyah', 'M', 'siyah', 99999]);
  const jeans = await request('Kot pantolon arıyorum, siyah olmasın, en fazla 999,99 TL');
  assert.deepEqual([jeans.type, jeans.q, jeans.exclude, jeans.maxK], ['Jean', null, ['siyah'], 99999]);
  assert.equal((await request('Kışlık mont önerir misin?')).type, 'Mont & Palto');
  assert.equal(await request('Sadece ayakkabıyı ucuzlat'), null);
  assert.equal(await request('MP10500 ofis için ek 2.000 TL, ayakkabı 38'), null);
  assert.equal((await request('Benzerini bul')).status, 'clarify');
});

test('fresh results remove changed variants, price, group, type and color, including visual matches', async () => {
  const codes = ['MP1','MP2','MP3','MP4','MP5','MP6','MP7'];
  const data = {
    search: async () => codes.map(c => tee(c)),
    async byCodes(ids, options) {
      assert.deepEqual(ids, codes);
      assert.deepEqual(options, { fresh: true });
      return [tee('MP1', { price: 500.01 }), tee('MP2', { color: 'Kırmızı' }), tee('MP3', { gender: 'kadin' }),
        tee('MP4', { sizes: [{ size: 'L', in_stock: true }, { size: 'M', in_stock: true, stock_count: 0 }] }),
        tee('MP5', { product_type: 'Elbise' }), tee('MP7'), tee('MP6')];
    },
  };
  for (const suffix of ['arıyorum', 'MP99 benzerini göster']) {
    const input = await parse(`Siyah erkek tişört M beden en fazla 500 TL ${suffix}`);
    const result = await findProducts(input, data, async () => ['MP99', ...codes, 'MP7']);
    assert.deepEqual(result.text.match(/MP\d+/g), ['MP6', 'MP7']);
    assert.doesNotMatch(result.text, /\[\[/);
  }
});

async function serve(t, options) {
  const server = createChatServer({ resolve: async () => ({}), findProducts, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}/chat`;
}

test('existing store v1: product search, product page info, outfit clarification and follow-up swap', async t => {
  const catalog = await localCatalog();
  t.after(() => catalog.close());
  const url = await serve(t, { data: catalog.data, recommend });
  async function ask(message, context = {}) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ message, session_id: 'store-test', context }) });
    assert.equal(res.status, 200);
    return (await res.json()).reply;
  }
  const cards = await ask('M beden siyah erkek tişört arıyorum, 1000 TL altı');
  const codes = cards.match(/MP\d+/g);
  assert.equal(codes.length, 4);
  for (const p of await catalog.data.byCodes(codes)) {
    assert.equal(p.product_type, 'Tişört');
    assert.equal(p.color, 'Siyah');
    assert.equal(p.gender, 'erkek');
    assert.ok(p.price < 1000 && p.sizes.some(v => v.size === 'M' && v.in_stock));
    assert.ok(catalog.matches({ ...p, code: p.groupcode, size: 'M', priceK: Math.round(p.price * 100) }));
  }
  assert.match(await ask('MP10025 hakkında bilgi verir misin?', { product: 'MP10025' }), /Stoktaki bedenler/);
  assert.match(await ask('MP10500 ofis için kombinle, ek 2.000 TL, siyah istemiyorum'), /Ayakkabı numaran/);
  const first = await ask('38');
  assert.match(first, /^MP10500 sabit/);
  const actions = reply => [...reply.matchAll(/\[\[sepet:(MP\d+):([^\]]+)\]\]/g)].map(([, code, size]) => [code, size]);
  assert.deepEqual(actions(first), [['MP33532', '38'], ['MP48755', 'Standart']]);

  // FashionCLIP isteğe bağlıdır. Sıralamadan bağımsız olarak yalnız ayakkabı değişmeli.
  const swapped = await ask('Sadece ayakkabıyı ucuzlat');
  assert.match(swapped, /^MP10500 sabit/);
  const parts = actions(swapped);
  assert.equal(parts.length, 2);
  const [[code, size], necklace] = parts;
  assert.deepEqual(necklace, ['MP48755', 'Standart']);
  assert.notEqual(code, 'MP33532');
  assert.equal(size, '38');
  const [before, after, fixed] = await catalog.data.byCodes(['MP33532', code, 'MP48755'], { fresh: true });
  assert.equal(after.groupcode, code);
  assert.equal(after.product_type, 'Ayakkabı');
  assert.equal(after.gender, 'kadin');
  assert.notEqual(after.color, 'Siyah');
  assert.ok(after.in_stock && after.sizes.some(v => v.size === size && v.in_stock && v.stock_count > 0));
  const priceK = p => Math.round(p.price * 100);
  assert.ok(catalog.matches({ ...after, code, size, priceK: priceK(after) }));
  const savedK = priceK(before) - priceK(after);
  const extraK = priceK(after) + priceK(fixed);
  assert.ok(savedK > 0 && extraK <= 200000);
  assert.ok(swapped.includes(`ek tutar ${(extraK / 100).toLocaleString('tr-TR')} TL`));
  assert.ok(swapped.includes(`Tasarrufun ${(savedK / 100).toLocaleString('tr-TR')} TL.`));
  assert.doesNotMatch(await ask('0 TL tişört arıyorum'), /MP\d+|\[\[/);
});

test('photo transport limits and origin gates; only local search sees the bytes and caption', async t => {
  let calls = 0, model = 0;
  const url = await serve(t, { resolve: () => { model++; }, findProducts: async input => {
    calls++;
    assert.equal(input.intent.beden, 'M');
    assert.equal(input.image.toString(), 'bytes');
    return { text: 'MP123' };
  } });
  const post = (body, type = 'image/png', origin = 'http://localhost:5173') => fetch(`${url}/image`, {
    method: 'POST', body, headers: { Origin: origin, 'Content-Type': type, 'X-Kivrim-Query': encodeURIComponent('M beden tişört') },
  });
  assert.equal((await post('bytes', 'image/png', 'https://other.invalid')).status, 403);
  assert.equal((await post('bytes', 'image/svg+xml')).status, 415);
  assert.equal((await post('')).status, 400);
  assert.equal((await post(Buffer.alloc(6 * 1024 * 1024 + 1))).status, 413);
  assert.deepEqual(await (await post('bytes')).json(), { reply: 'MP123' });
  assert.equal(calls, 1);
  assert.equal(model, 0);
});
