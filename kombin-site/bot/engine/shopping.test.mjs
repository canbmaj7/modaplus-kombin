import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createChatServer } from '../server.mjs';
import { shoppingTurn } from '../shopping.mjs';
import { localCatalog } from './demo/catalog.mjs';
import { findProducts } from './search.mjs';
import { recommend } from './index.mjs';

let catalog, server, url, now = 0;
const services = {
  recommend,
  // Bu test kart ve oturum akışını ölçer; gerçek görsel sıralama ayrı testlerde çalışır.
  findProducts: (input, data, rank) => findProducts(input, data, rank ?? (input.filters?.code
    ? async r => (await data.search({ types: ['Tişört'], groups: ['kadin'], maxK: r.maxK ?? null }))
      .map(row => row.groupcode).filter(code => code !== r.code)
    : undefined)),
  resolve: async () => ({}),
};
before(async () => {
  catalog = await localCatalog();
  services.data = catalog.data;
  server = createChatServer({ ...services, now: () => now });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}/chat`;
});
after(async () => {
  await new Promise(done => server.close(done));
  await catalog.close();
});
function conversation(session_id) {
  return async (message, context = {}, user_id = null, image) => {
    const response = await fetch(url + (image ? '/image' : ''), {
      method: 'POST', headers: image ? { 'Content-Type': 'image/webp', 'X-Kivrim-Session': session_id,
        'X-Kivrim-Shopping': '1', 'X-Kivrim-Query': encodeURIComponent(message) } : { 'Content-Type': 'application/json' },
      body: image ?? JSON.stringify({ message, session_id, user_id, context: { shopping_v: 1, ...context } }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.doesNotMatch(body.reply, /MP\d+|ürün kod|\[\[/i);
    assert.notEqual(body.status, 'error', body.reply);
    return body;
  };
}

test('occasion → non-black suit → budget and size, with men’s follow-up', async () => {
  const ask = conversation('wedding');
  assert.match((await ask('Arkadaşımın düğününe gideceğim, çok abartılı olmayan şık bir şeyler arıyorum.')).reply, /Takım elbise/);
  assert.match((await ask('Takım elbise olsun ama siyah istemiyorum.')).reply, /Bütçen ve bedenin/);
  const suits = await ask('5000 lira, L beden.');
  assert.ok(suits.cards.length, suits.reply);
  assert.ok(suits.cards.every(p => p.type === 'Takım Elbise' && p.color !== 'Siyah' && p.priceK <= 500000 && p.size === 'L'));
  const groom = conversation('groom');
  await groom('Damatlık');
  const shirts = await groom('Gömlek');
  assert.ok(shirts.cards.length && shirts.cards.every(c => c.group === 'erkek' && c.type === 'Gömlek'), shirts.reply);
});

test('lower bounds are strict, not a cap; unavailable prices require opt-in for alternatives', async () => {
  const ask = conversation('price');
  for (const text of ['siyah kazak 750tlden pahalı', '750 TL’den pahalı siyah kazak', '750 tl üzeri siyah kazak']) {
    const list = await ask(text);
    assert.ok(list.cards.length && list.cards.every(c => c.color === 'Siyah' && c.priceK > 75000), text + ': ' + list.reply);
  }
  const none = await ask('1500 tl pahalı kazak');
  assert.equal(none.status, 'no_match');
  assert.deepEqual(none.cards, []);
  assert.match(none.reply, /1\.299,99 TL/);
  const examples = await ask(none.suggestions[0]);
  assert.equal(examples.cards[0]?.priceK, 129999, examples.reply);
  const below = await ask('750 TL altı siyah kazak');
  assert.ok(below.cards.length && below.cards.every(c => c.priceK < 75000 && c.color === 'Siyah'));
});

test('selection, independent slots, sport-only swap, failed swap leaves previous locks', async () => {
  const ask = conversation('sweater');
  const list = await ask('750 TL altında erkek kazak arıyorum.');
  assert.equal(list.cards.length, 4, list.reply);
  assert.ok(list.cards.every(c => c.group === 'erkek' && c.priceK < 75000));
  const selected = await ask('İkincisini beğendim.');
  assert.match(selected.reply, /seçildi/);
  const clarification = await ask('Bunu sabitle, altına güzel bir pantolon ve ayakkabı öner.');
  assert.match(clarification.reply, /Pantolon bedenin ve ayakkabı numaran/);
  const outfit = await ask('32 ve 40.');
  assert.deepEqual(outfit.cards.map(c => c.size), [null, '32', '40'], outfit.reply);
  assert.equal(outfit.cards[0].code, list.cards[1].code);
  assert.equal((await ask('Sadece ayakkabıyı değiştir, ek bütçe 0 TL')).status, 'no_match');
  const updated = await ask('Ayakkabıyı daha spor bir şeyle değiştir.');
  assert.deepEqual(updated.cards.slice(0, 2), outfit.cards.slice(0, 2), updated.reply);
  assert.notEqual(updated.cards[2].code, outfit.cards[2].code);
  assert.match(updated.cards[2].name, /spor|koşu|sneaker|running|antrenman/i);
  assert.equal(updated.cards[2].changed, true);
});

test('Kombinle on a search card keeps the clicked sweater after the size prompt', async () => {
  const ask = conversation('combine-card');
  const start = await ask('Kombin oluştur');
  assert.equal(start.status, 'clarify');
  assert.match(start.reply, /Kombinle/);
  assert.ok(start.suggestions.includes('Fotoğraf yükle'));
  const list = await ask(start.suggestions.find(s => s === 'Erkek kazak'));
  const sweater = list.cards[1];
  assert.ok(sweater, list.reply);
  const prompt = await ask('Bunu kombinle', { selected_code: sweater.code });
  assert.equal(prompt.status, 'clarify');
  assert.match(prompt.reply, /Pantolon bedenin ve ayakkabı numaran/);
  const outfit = await ask('32 ve 40');
  assert.equal(outfit.cards[0]?.code, sweater.code, outfit.reply);
  assert.deepEqual(outfit.cards.slice(1).map(c => [c.type, c.size]), [['Pantolon', '32'], ['Ayakkabı', '40']]);
});

test('38 40: explain the unavailable trouser size and keep the shoe size on retry', async () => {
  const ask = conversation('size-retry');
  const list = await ask('750 TL altında erkek kazak arıyorum');
  const sweater = list.cards[0];
  await ask('Bunu seç', { selected_code: sweater.code });
  await ask('Bunu kombinle');
  const retry = await ask('38 40');
  assert.equal(retry.status, 'no_match');
  assert.deepEqual(retry.cards, []);
  assert.match(retry.reply, /38 beden pantolon/);
  assert.match(retry.reply, /40/);
  assert.ok(retry.suggestions.includes('32') && !retry.suggestions.includes('38'));
  const outfit = await ask('32');
  assert.equal(outfit.cards[0]?.code, sweater.code, outfit.reply);
  assert.deepEqual(outfit.cards.slice(1).map(c => c.size), ['32', '40']);
});

test('PDP and cart references, one requested item, bare shoe size, no silent budget relaxation', async () => {
  const ask = conversation('pdp');
  const page = { product: 'MP10025' };
  const info = await ask('Bu ürün hakkında bilgi verir misin?', page);
  const cheap = await ask('Bunun daha ucuzu var mı?', page);
  assert.ok(cheap.cards.every(c => c.priceK < info.cards[0].priceK));
  const black = await ask('Bunun siyahı var mı?', page);
  assert.ok(black.cards.length && black.cards.every(c => c.color === 'Siyah'), black.reply);
  const similar = await ask('Buna benzer başka modeller göster.', page);
  assert.ok(similar.cards.length && similar.cards.every(c => c.code !== page.product && c.type === 'Tişört'));
  assert.match((await ask('Buna ayakkabı öner', page)).reply, /Ayakkabı numaran/);
  const pair = await ask('40');
  assert.deepEqual(pair.cards.map(c => c.type), ['Tişört', 'Ayakkabı'], pair.reply);
  assert.equal(pair.cards[1].size, '40');
  const cart = await ask('Sepetimdeki parçayı kombinle, ayakkabı 38, ek bütçe 2000 TL', { cart: [{ code: 'MP10500', size: 'M' }] });
  assert.equal(cart.cards[0]?.code, 'MP10500', cart.reply);
  assert.equal(cart.cards[0].size, 'M');
  assert.ok(cart.cards.slice(1).reduce((n, c) => n + c.priceK, 0) <= 200000);
});

test('card actions, ambiguity, account isolation, expiration and comparison', async () => {
  const ask = conversation('buttons');
  const list = await ask('Erkek kazak');
  assert.equal((await ask('Kazak sabitle')).status, 'clarify');
  assert.equal((await ask('Bunu seç', { selected_code: 'MP10025' })).status, 'clarify');
  const comparison = await ask('İlk ikisini karşılaştır');
  assert.deepEqual(comparison.cards, list.cards.slice(0, 2));
  assert.match((await ask('Bunu sabitle', { selected_code: comparison.cards[1].code })).reply, /sabitlendi/);
  assert.equal((await ask('İkincisini seç', {}, 'u_1')).status, 'clarify');
  await ask('Erkek kazak');
  now += 20 * 60 * 1000;
  assert.equal((await ask('İkincisini seç')).status, 'clarify');
});

test('wardrobe has no SKU, no file in session and never contributes to total', async () => {
  const image = Buffer.from('local-only');
  const visualSearch = async r => { assert.equal(r.image, image); r.describe({ type: 'Tişört', color: 'Pembe', group: 'kadin' }); return []; };
  const { state, response } = await shoppingTurn(null, { message: 'Bu tişört zaten bende var. Altına ne giyebilirim? 2000 TL', image, context: {} },
    { ...services, visualSearch, resolve() { assert.fail('image must not reach model'); } });
  assert.match(response.reply, /bütçeye katmıyorum/);
  assert.doesNotMatch(JSON.stringify(state), /local-only|Buffer|image/);
  const next = await shoppingTurn(state, { message: '28 ve 38', context: {} }, services);
  const result = next.state.result;
  assert.ok(result?.anchor.owned, next.response.reply);
  assert.equal(result.anchor.code, undefined);
  assert.equal(result.totalK, result.extraK);
  assert.ok(result.totalK <= 200000);
  assert.deepEqual(next.response.cards.map(c => c.type), ['Pantolon', 'Ayakkabı']);
});

const sample = new URL('../../site/public/urunler/10025.webp', import.meta.url);
const local = new URL('../../../../.kivrim-fashionclip-local/', import.meta.url);
const index = process.env.KIVRIM_EMBEDDINGS || new URL('output/embeddings.sqlite', local);
const ready = [sample, index, new URL('.venv/bin/python', local), new URL('model/model.safetensors', local)].every(existsSync);
test('local FashionCLIP upload: similar products and subsequent owned outfit use the same session',
  { skip: !ready }, async () => {
    const ask = conversation('real-image');
    const similar = await ask('Buna benzer bir şey arıyorum.', {}, null, readFileSync(sample));
    assert.equal(similar.cards.length, 4, similar.reply);
    assert.ok(similar.cards.every(p => p.type === 'Tişört' && p.code !== 'MP10025'));
    const owned = await ask('Fotoğraftaki bende var, kombinle');
    assert.match(owned.reply, /Pembe tişört/);
    const outfit = await ask('28 ve 38');
    assert.deepEqual(outfit.cards.map(c => c.type), ['Pantolon', 'Ayakkabı'], outfit.reply);
  });
