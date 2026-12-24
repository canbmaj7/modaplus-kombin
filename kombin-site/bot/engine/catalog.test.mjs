import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { localCatalog } from './demo/catalog.mjs';
import { createChatServer } from '../server.mjs';
import { openKnowledge, openVision } from './knowledge.mjs';
import { createRecommender } from './index.mjs';

const input = { intent: 'build', anchor: { code: 'MP10500', size: 'M' }, constraints: {
  sizeBySlot: { footwear: '38' }, excludedColors: ['Siyah'], budget: { limitK: 200000, scope: 'extra' }, occasion: 'ofis' } };

test('real catalog → B HTTP → C → store; local A chat uses the same engine', async t => {
  const catalog = await localCatalog();
  t.after(() => catalog.close());
  const knowledge = openKnowledge();
  const vision = openVision();
  t.after(() => { knowledge.close(); vision?.close(); });
  const recommend = createRecommender({ knowledge, vision });
  const { data } = catalog;
  const first = await recommend(input, data);
  assert.equal(first.status, 'ok');
  assert.deepEqual(await recommend(input, data), first);
  assert.equal(first.items[0].size, '38');
  assert.ok(first.extraK <= 200000);
  assert.ok([first.anchor, ...first.items].every(catalog.matches));
  assert.ok(first.items.every(i => i.color !== 'Siyah'));
  const swap = await recommend({ intent: 'cheaper', previous: first, swapSlot: 'footwear' }, data);
  assert.equal(swap.status, 'ok');
  assert.ok(swap.deltaK < 0);
  assert.deepEqual(swap.anchor, first.anchor);
  assert.deepEqual(swap.items[1], first.items[1]);
  assert.ok(swap.items.every(catalog.matches));
  if (vision) {
    assert.ok(Math.abs(vision.compareTo('MP44189')('MP44203') - 0.936768) < 0.00001);
    assert.equal(swap.items[0].similarity, vision.compareTo(first.items[0].code)(swap.items[0].code));
  }
  t.diagnostic(JSON.stringify({ first: first.items.map(i => i.code), extraK: first.extraK,
    next: swap.items[0].code, deltaK: swap.deltaK, cosine: swap.items[0].similarity }));
  const chat = createChatServer({ recommend, data, resolve: async () => ({}) });
  chat.listen(0, '127.0.0.1');
  await once(chat, 'listening');
  t.after(() => new Promise(resolve => chat.close(resolve)));
  async function send(message) {
    const response = await fetch(`http://127.0.0.1:${chat.address().port}/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, session_id: 'catalog-test', context: { stylist_v: 2 } }),
    });
    const { reply } = await response.json();
    return JSON.parse(reply.match(/\[\[stil:v2:(.*)\]\]$/)[1]);
  }
  const built = await send('MP10500 ofis için ek 2.000 TL, ayakkabı 38, siyah istemiyorum');
  assert.equal(built.status, 'ok');
  assert.equal(built.remainingK, 200000 - first.extraK);
  const changed = await send('Sadece ayakkabıyı daha ucuz bir modelle değiştir');
  assert.equal(changed.status, 'ok');
  assert.equal(changed.changed, swap.items[0].code);
  assert.equal(changed.deltaK, swap.deltaK);
});
