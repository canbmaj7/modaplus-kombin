import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecommender } from './index.mjs';
import { pilot } from './taxonomy/definitions.mjs';
import { shortlist, pairs } from './ranking.mjs';

const knowledge = { targets: pilot.targets, age: () => null };
const recommend = createRecommender({ knowledge, vision: null });
const product = (n, type, color, priceK, size) => ({ groupcode: `MP99000${n}`, product_type: type,
  gender: 'kadin', age_group: 'yetiskin', color, priceK, sizes: [{ size, in_stock: true }] });
const dress = product(1, 'Elbise', 'Bordo', 150000, 'M');
const shoe = product(2, 'Ayakkabı', 'Krem', 120000, '38');
const necklace = product(3, 'Kolye', 'Altın', 45000, 'Standart');
const alternative = product(4, 'Ayakkabı', 'Bej', 90000, '38');
const input = { intent: 'build', anchor: { code: dress.groupcode, size: 'M' }, constraints: {
  budget: { scope: 'extra', limitK: 200000 }, sizeBySlot: { footwear: '38' }, excludedColors: ['Siyah'] } };
function adapter({ shoes = [shoe], jewelry = [necklace], anchor = dress, refresh = rows => rows } = {}) {
  const products = [anchor, ...shoes, ...jewelry];
  return {
    search: async ({ types: [type] }) => type === 'Ayakkabı' ? shoes : type === 'Kolye' ? jewelry : [anchor],
    byCodes: async (codes, { fresh } = {}) => {
      const rows = products.filter(p => codes.includes(p.groupcode));
      return fresh ? refresh(rows) : rows;
    },
  };
}
const start = () => recommend(input, adapter());

test('fixture: a fresh read includes all three codes; swap retains both sizes and constraints', async () => {
  let checked;
  const first = await recommend(input, adapter({ refresh: rows => { checked = rows; return rows; } }));
  assert.deepEqual(checked, [dress, shoe, necklace]);
  assert.deepEqual([first.extraK, first.totalK, first.deltaK], [165000, 315000, null]);
  const next = await recommend({ intent: 'cheaper', previous: first, swapSlot: 'footwear' }, adapter({ shoes: [shoe, alternative] }));
  assert.deepEqual([next.extraK, next.totalK, next.deltaK], [135000, 285000, -30000]);
  assert.equal(200000 - next.extraK, 65000);
  assert.deepEqual(next.anchor, first.anchor);
  assert.deepEqual(next.items[1], first.items[1]);
  assert.equal(next.items[0].code, alternative.groupcode);
  assert.deepEqual(next.constraints, first.constraints);
});
for (const [scope, limitK, expected] of [['extra', 0, 'no_match'], ['all', 200000, 'no_match'],
  ['extra', 165000, 'ok'], ['extra', 164999, 'no_match'], ['all', 315000, 'ok'], ['all', 314999, 'no_match']]) {
  test(`${scope} ${limitK} kuruş`, async () => {
    const result = await recommend({ ...input, constraints: { ...input.constraints, budget: { scope, limitK } } }, adapter());
    assert.equal(result.status, expected);
  });
}
for (const [description, patch] of Object.entries({
  audience: { gender: 'cocuk' }, age: { age_group: 'cocuk' }, unknownAge: { age_group: undefined },
  duplicate: { groupcode: dress.groupcode }, wrongType: { product_type: 'Bot' }, color: { color: 'SİYAH' },
  wrongSize: { sizes: [{ size: '39', in_stock: true }] }, empty: { sizes: [{ size: '38', in_stock: true, stock_count: 0 }] },
  soldOut: { sizes: [{ size: '38', in_stock: false }, { size: '39', in_stock: true }] },
})) {
  test(`pre-score filter: ${description}`, async () => {
    const profile = { source: 'history', colors: ['Siyah'], support: { Siyah: 5 } };
    const result = await recommend({ ...input, profile }, adapter({ shoes: [{ ...shoe, ...patch }] }));
    assert.equal(result.status, 'no_match');
    assert.deepEqual(result.items, []);
  });
}
for (const [name, patch, status] of [['lost stock', { sizes: [{ size: '38', in_stock: false }] }, 'no_match'],
  ['over budget', { priceK: 155001 }, 'no_match'], ['malformed price', { priceK: null }, 'error'],
  ['forbidden color', { color: 'Siyah' }, 'no_match']]) {
  test(`fresh: ${name}`, async () => {
    const result = await recommend(input, adapter({ refresh: rows => rows.map(p => p === shoe ? { ...p, ...patch } : p) }));
    assert.equal(result.status, status);
    assert.equal(result.totalK, null);
  });
}
test('fresh: timeout is not empty search; stale candidates cannot authorize success', async () => {
  const result = await recommend(input, adapter({ refresh() { throw new Error('timeout'); } }));
  assert.equal(result.status, 'error');
  assert.equal(result.anchor, null);
});
test('fresh: verified fallback and changed retained price are both accounted for', async () => {
  const result = await recommend(input, adapter({ shoes: [shoe, alternative], refresh: rows => rows.filter(p => p !== shoe) }));
  assert.equal(result.items[0].code, alternative.groupcode);
  const previous = await start();
  const next = await recommend({ intent: 'cheaper', previous, swapSlot: 'footwear' }, adapter({ shoes: [alternative],
    refresh: rows => rows.map(p => p === necklace ? { ...p, priceK: 50000 } : p) }));
  assert.equal(next.deltaK, -25000);
});
test('cheaper requires both a cheaper item and a lower basket; no replacement of locked pieces', async () => {
  const swap = { intent: 'cheaper', previous: await start(), swapSlot: 'footwear' };
  for (const [priceK, other] of [[120001, 30000], [119999, 50000]]) {
    assert.equal((await recommend(swap, adapter({ shoes: [{ ...alternative, priceK }], jewelry: [{ ...necklace, priceK: other }] }))).status, 'no_match');
  }
  assert.equal((await recommend(swap, adapter({ shoes: [alternative], refresh: rows => rows.filter(p => p !== necklace) }))).status, 'no_match');
  assert.equal((await recommend({ ...swap, anchor: { code: dress.groupcode, size: 'S' } }, adapter())).status, 'clarify');
});
test('vision sees only affordable in-scope alternatives, never an anchor or locked item', async () => {
  const seen = [];
  const vision = { compareTo(code) {
    assert.equal(code, shoe.groupcode);
    return c => { seen.push(c); return c === 'MP990005' ? 0.9 : 0.5; };
  } };
  const swap = createRecommender({ knowledge, vision });
  const shoes = [shoe, alternative, { ...alternative, groupcode: 'MP990005' },
    { ...alternative, groupcode: 'MP990006', priceK: 200001 }, { ...alternative, groupcode: 'MP990007', color: 'Siyah' }];
  const next = await swap({ intent: 'swap', previous: await start(), swapSlot: 'footwear' }, adapter({ shoes }));
  assert.deepEqual(seen, ['MP990004', 'MP990005']);
  assert.equal(next.items[0].similarity, 0.9);
  assert.equal(next.items[0].code, 'MP990005');
});
test('jewelry swap keeps shoe; explicit color overrides history', async () => {
  const result = await recommend({ action: 'swap', previous: await start(), istek: { parca: 'kolye', renk: 'Gümüş' } },
    adapter({ jewelry: [necklace, product(5, 'Kolye', 'Gümüş', 35000, 'Standart')] }));
  assert.equal(result.items[0].code, shoe.groupcode);
  assert.equal(result.items[1].color, 'Gümüş');
});
test('current target size wins; a different size for a locked item is not silently accepted', async () => {
  const previous = await start();
  const request = { previous, action: 'swap', beden: '39', istek: { parca: 'ayakkabı' } };
  const shoes = [alternative, product(5, 'Ayakkabı', 'Krem', 90000, '39')];
  const result = await recommend(request, adapter({ shoes }));
  assert.equal(result.items[0].size, '39');
  assert.equal((await recommend({ ...request, swapSlot: 'jewelry' }, adapter())).status, 'clarify');
});
test('cart line size survives flattened code and the fresh read', async () => {
  const line = { code: dress.groupcode, size: 'XS' };
  const request = { action: 'build', code: line.code, cart: [line], beden: '38' };
  assert.equal((await recommend(request, adapter())).status, 'no_match');
  const cart = [line, { ...line, size: 'M' }];
  assert.equal((await recommend({ ...request, cart }, adapter())).status, 'clarify');
  const result = await recommend({ ...request, anchor: { source: 'cart', size: 'M' }, cart }, adapter());
  assert.equal(result.anchor.size, 'M');
});
test('requested shoe color is a hard constraint independent of profile or vision', async () => {
  const result = await recommend({ ...input, istek: { parca: 'ayakkabı', renk: 'Kırmızı' },
    profile: { colors: ['Krem'], support: { Krem: 6 }, source: 'history' } }, adapter());
  assert.equal(result.status, 'no_match');
});
test('bounded and deterministic shortlist preserves affordable tail', () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({ code: `MP${100 + i}`, name: '', color: 'Krem', priceK: 60 - i }));
  const list = shortlist(rows, dress, {});
  assert.equal(list.length, 12);
  assert.deepEqual(list, shortlist(rows.toReversed(), dress, {}));
  assert.ok(list.some(i => i.priceK === 1));
  assert.equal(pairs(list, list.map(i => ({ ...i, code: i.code + '1' })), () => true).length, 144);
});
test('missing size, ambiguous cart, ambiguous search and absent swap target ask a question', async () => {
  for (const item of [{ ...input, constraints: {} }, { ...input, anchor: { code: '@cart' }, cart: [{ code: 'MP1' }, { code: 'MP2' }] },
    { ...input, anchor: { q: 'elbise' } }, { intent: 'swap', previous: await start() }]) {
    const result = await recommend(item, { ...adapter(), search: async () => [dress, dress] });
    assert.equal(result.status, 'clarify');
    assert.ok(result.question);
  }
});
