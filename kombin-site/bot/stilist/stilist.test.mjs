import test from 'node:test';
import assert from 'node:assert/strict';
import { bedenSec, recommend } from './index.mjs';
import { createChatServer } from '../server.mjs';

const urun = (n, product_type, color, price, sizes = ['Standart'], ek = {}) => ({
  groupcode: `MP${n}`, name: `${color} ${product_type}`, product_type, color, price, gender: 'kadin', season: 'tum_sezon', in_stock: true,
  sizes: sizes.map((size) => ({ size, in_stock: true, stock_count: 3 })), ...ek,
});
const katalog = [
  urun(1, 'Mont & Palto', 'Taba', 5000, ['S', 'M'], { season: 'kis' }),
  urun(10, 'Pantolon', 'Siyah', 1000, ['28', '30']), urun(11, 'Pantolon', 'Gri', 600, ['28', '30']), urun(12, 'Şort', 'Siyah', 200, ['28']),
  urun(20, 'Ayakkabı', 'Siyah', 2000, ['37', '39']), urun(21, 'Ayakkabı', 'Kahverengi', 900, ['37', '38']), urun(22, 'Ayakkabı', 'Beyaz', 500, ['36']),
  urun(23, 'Ayakkabı', 'Bej', 100, ['38'], { in_stock: false }), urun(24, 'Ayakkabı', 'Siyah', 50, ['38'], { gender: 'erkek' }),
];
const data = {
  byCodes: async (codes) => codes.flatMap((c) => katalog.filter((p) => p.groupcode === c && p.in_stock)),
  search: async ({ types, groups, maxK, exclude }) => katalog.filter((p) => p.in_stock && types.includes(p.product_type) && groups.includes(p.gender) && !exclude.includes(p.groupcode) && (maxK === null || p.price * 100 <= maxK)),
};
const input = (ek = {}) => ({ action: 'build', code: 'MP1', istek: { ortam: null, butce: null, renk: null, kime: null, parca: null }, previous: null, budgetK: null, scope: 'extra', beden: null, exclude: [], profile: { colors: [] }, cart: [], ...ek });
const bozuk = { sec: async () => { throw new Error('kapalı'); } };
const kodlar = (r) => r.items.map((p) => p.code);

test('LLM seçimi kullanılır, tutar katalogdan hesaplanır', async () => {
  let gelen;
  const r = await recommend(input(), data, { sec: async (x) => { gelen = x; return [x.havuz[0].findIndex((p) => p.groupcode === 'MP11'), x.havuz[1].findIndex((p) => p.groupcode === 'MP21')]; } });
  assert.deepEqual([r.status, ...kodlar(r), r.extraK, r.totalK, r.kaynak], ['ok', 'MP11', 'MP21', 150000, 650000, 'llm']);
  assert.ok(!gelen.havuz.flat().some((p) => ['MP12', 'MP23', 'MP24'].includes(p.groupcode)), 'kışlık parçaya şort, stoksuz ya da başka cinsiyet aday olmaz');
});
test('LLM hata verirse, aday dışı seçerse ya da bütçeyi aşarsa kural seçer', async () => {
  for (const sec of [bozuk.sec, async () => [99, 99], async () => [0], async () => null]) assert.equal((await recommend(input(), data, { sec })).kaynak, 'kural');
  const r = await recommend(input({ budgetK: 160000 }), data, { sec: async ({ havuz }) => havuz.map((h) => h.reduce((m, p, i) => (p.price > h[m].price ? i : m), 0)) });
  assert.equal(r.kaynak, 'kural');
  assert.ok(r.extraK <= 160000);
});
test('bütçe: ek ve toplam ayrı sayılır, sığmazsa no_match', async () => {
  assert.equal((await recommend(input({ budgetK: 50000 }), data, bozuk)).status, 'no_match');
  assert.equal((await recommend(input({ budgetK: 500000, scope: 'all' }), data, bozuk)).status, 'no_match');
  const r = await recommend(input({ budgetK: 620000, scope: 'all' }), data, bozuk);
  assert.ok(r.status === 'ok' && r.totalK <= 620000);
});
test('daha ucuz: tek parça değişir, tutar düşer, sıra korunur', async () => {
  const previous = { items: [{ code: 'MP10', size: '28' }, { code: 'MP20', size: '37' }], extraK: 300000 };
  const r = await recommend(input({ action: 'cheaper', previous }), data, bozuk);
  assert.equal(r.items[0].code, 'MP10');
  assert.notEqual(r.items[1].code, 'MP20');
  assert.ok(r.extraK < 300000);
});
test('istenmeyen renk çıkar, uygun parça kalır', async () => {
  const previous = { items: [{ code: 'MP11', size: '28' }, { code: 'MP20', size: '37' }], extraK: 260000 };
  const r = await recommend(input({ previous, exclude: ['siyah'] }), data, bozuk);
  assert.equal(r.items[0].code, 'MP11');
  assert.ok(r.items.every((p) => p.color !== 'Siyah'));
});
test('beden: 38 yoksa başka numara önerilmez', async () => {
  assert.equal(bedenSec(katalog[4], '38'), null);
  assert.equal(bedenSec(katalog[5], '38'), '38');
  assert.equal(bedenSec(katalog[1], '38'), '28');
  const r = await recommend(input({ beden: '38' }), data, bozuk);
  assert.deepEqual([r.items[1].code, r.items[1].size], ['MP21', '38']);
});
test('abiye parçanın yanına topuklu varken düz ayakkabı aday olmaz', async () => {
  const ek = [urun(30, 'Elbise', 'Lacivert', 4000, ['S'], { name: 'Lacivert Abiye Elbise' }), urun(31, 'Ayakkabı', 'Gri', 900, ['37'], { name: 'Gri Topuklu Ayakkabı' }), urun(32, 'Çanta', 'Gri', 400)];
  katalog.push(...ek);
  try { assert.deepEqual(kodlar(await recommend(input({ code: 'MP30' }), data, bozuk)), ['MP31', 'MP32']); } finally { katalog.splice(-ek.length); }
});
test('sohbet sunucusu motorun kombinini, ucuzunu ve renk düzeltmesini kabul eder', async (t) => {
  const server = createChatServer({ recommend: (i, d) => recommend(i, d, bozuk), data, resolve: async () => ({}) }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  const sor = async (message) => (await (await fetch(`http://127.0.0.1:${server.address().port}/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, session_id: 's', user_id: null, context: { product: 'MP1', stylist_v: 2 } }) })).json()).reply;
  for (const m of ['Buna ne yakışır?', 'Daha ucuz olsun', 'Siyah olmasın']) assert.match(await sor(m), /"status":"ok"/, m);
});
