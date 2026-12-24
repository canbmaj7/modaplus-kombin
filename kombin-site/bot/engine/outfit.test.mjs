import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecommender, outfitTypes, sizeSlots } from './index.mjs';

const recommend = createRecommender({ knowledge: { age: () => 'yetiskin' }, vision: null });
const row = (code, type, color, size, priceK, name = type) => ({
  groupcode: code, product_type: type, color, name, gender: 'erkek', priceK,
  sizes: [{ size, in_stock: true, stock_count: 1 }],
});
const knit = row('MP1', 'Kazak', 'Bordo', 'L', 70000);
const pants = row('MP2', 'Pantolon', 'Lacivert', '32', 40000);
const shoe = row('MP3', 'Ayakkabı', 'Bordo', '40', 60000, 'Klasik Ayakkabı');
const sneaker = row('MP4', 'Ayakkabı', 'Beyaz', '40', 50000, 'Spor Ayakkabı');
const wardrobe = { owned: true, type: 'Tişört', group: 'erkek', color: 'Mavi', name: 'Mavi tişört' };
const constraints = { sizeBySlot: { bottom: '32', footwear: '40' } };
const build = { anchor: { code: knit.groupcode, size: 'L' }, constraints };
function adapter(rows = [knit, pants, shoe], refresh = p => p) {
  return {
    search: async ({ types }) => rows.filter(p => types.includes(p.product_type)),
    byCodes: async (codes, { fresh } = {}) => rows.filter(p => codes.includes(p.groupcode)).map(p => fresh ? refresh(p) : p),
  };
}

test('ask for an anchor first, then only the missing slots in display order', async () => {
  const first = await recommend({}, adapter());
  assert.equal(first.status, 'clarify');
  assert.doesNotMatch(first.question, /ayakkabı/i);
  const second = await recommend({ anchor: build.anchor }, adapter());
  assert.deepEqual(second.missingSlots, ['bottom', 'footwear']);
  assert.match(second.question, /Pantolon bedenin ve ayakkabı numaran/);
  const third = await recommend({ anchor: build.anchor, targets: ['Pantolon'], constraints: { sizeBySlot: { bottom: 'L' } } }, adapter());
  assert.deepEqual(third.missingSlots, ['bottom']);
  assert.deepEqual(sizeSlots(outfitTypes('Takım Elbise', 'erkek')), ['footwear']);
  assert.deepEqual(outfitTypes('Tişört', 'erkek', 'günlük', 'yaz'), ['Şort', 'Sandalet & Terlik']);
});

test('menswear: two exact sizes, only the targeted shoe can change, sport checked again on refresh', async () => {
  const previous = await recommend(build, adapter());
  assert.deepEqual(previous.items.map(i => [i.type, i.size]), [['Pantolon', '32'], ['Ayakkabı', '40']]);
  assert.equal(previous.totalK, 170000);
  const swap = { action: 'swap', previous, swapSlot: 'footwear', style: 'spor' };
  const rows = [knit, pants, shoe, { ...shoe, groupcode: 'MP5' }, sneaker];
  const next = await recommend(swap, adapter(rows));
  assert.deepEqual(next.anchor, previous.anchor);
  assert.deepEqual(next.items[0], previous.items[0]);
  assert.equal(next.items[1].code, sneaker.groupcode);
  assert.equal(next.deltaK, -10000);
  assert.equal((await recommend(swap, adapter(rows, p => p === sneaker ? { ...p, name: 'Klasik' } : p))).status, 'no_match');
  assert.equal((await recommend(swap, adapter(rows, p => p === pants ? { ...p, in_stock: false } : p))).status, 'no_match');
});

test('wardrobe reference never sends a code or image to B; one-piece swap charges only new products', async () => {
  const data = adapter([shoe]);
  const calls = [];
  const result = await recommend({ anchor: { ...wardrobe, image: 'private' }, targets: ['Ayakkabı'],
    constraints: { ...constraints, budget: { scope: 'all', limitK: 60000 } } }, {
    ...data, byCodes(codes, opts) { calls.push(codes); return data.byCodes(codes, opts); },
  });
  assert.deepEqual(calls, [[shoe.groupcode]]);
  assert.equal(result.anchor.owned, true);
  assert.equal(result.anchor.priceK, 0);
  assert.equal(result.anchor.code, undefined);
  assert.equal(result.anchor.image, undefined);
  assert.equal(result.totalK, result.extraK);
  const swap = { action: 'cheaper', previous: result, swapSlot: 'footwear' };
  const next = await recommend(swap, adapter([sneaker]));
  assert.deepEqual(next.anchor, result.anchor);
  assert.equal(next.totalK, 50000);
  assert.equal(next.deltaK, -10000);
  assert.equal((await recommend({ ...swap, anchor: { ...wardrobe, color: 'Sarı' } }, adapter([sneaker]))).status, 'clarify');
});

test('single-piece recommendations reject out-of-scope and stale variants, even on a wardrobe anchor', async () => {
  const input = { anchor: wardrobe, targets: ['Pantolon'], constraints: { ...constraints, budget: { scope: 'extra', limitK: 40000 } } };
  for (const patch of [{ gender: 'kadin' }, { age_group: 'cocuk' }, { priceK: 40001 }, { sizes: [{ size: '34', in_stock: true }] }]) {
    const result = await recommend(input, adapter([pants], p => ({ ...p, ...patch })));
    assert.equal(result.status, 'no_match');
    assert.equal(result.totalK, null);
  }
});
