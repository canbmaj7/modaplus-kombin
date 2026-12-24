import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openVision } from './knowledge.mjs';
import { visualSearch } from './visual-search.mjs';

const local = new URL('../../../../.kivrim-fashionclip-local/', import.meta.url);
const python = fileURLToPath(new URL('.venv/bin/python', local));
const ontology = new URL('./ontology/ontology.sqlite', import.meta.url);
const index = process.env.KIVRIM_EMBEDDINGS || new URL('output/embeddings.sqlite', local);
const shirt = new URL('../../site/public/urunler/10025.webp', import.meta.url);
const code = 'MP10025';
const missingIndex = !existsSync(ontology) || !existsSync(index);
const pillow = existsSync(python) && spawnSync(python, ['-I', '-B', '-c', 'from PIL import Image'],
  { env: {}, timeout: 5000 }).status === 0;
const missingModel = missingIndex || !pillow || ![shirt, new URL('model/model.safetensors', local)].every(existsSync);
if (process.env.KIVRIM_REQUIRE_VISION === '1') {
  assert.ok(!missingIndex && !missingModel, 'Görsel test için model, indeks, Pillow ve örnek görsel gerekli.');
}

// Generate upload variants in memory only, without invoking the retrieval decoder.
function fixture(body, input) {
  return execFileSync(python, ['-I', '-B', '-c', `import sys, io\nfrom PIL import Image\n${body}`],
    { input, env: {}, timeout: 5000 });
}

test('code: full ranked pool, same type and audience, stock, price and normalized colors', { skip: missingIndex }, async t => {
  const db = new DatabaseSync(ontology, { readOnly: true });
  const vision = openVision(index);
  t.after(() => { db.close(); vision.close(); });
  const top = await visualSearch({ code });
  assert.equal(new Set(top).size, 40);
  assert.equal(top.length, 40);
  assert.equal(top[0], 'MP10034');
  assert.ok(!top.includes(code));
  const row = db.prepare('SELECT product_type, target_group, age_group FROM products WHERE groupcode=?');
  for (const hit of top) assert.deepEqual(row.get(hit), row.get(code));

  const options = { code, size: 'L', color: 'yesil', maxK: 29999 };
  const compare = vision.compareTo(code);
  const expected = db.prepare(`SELECT p.groupcode FROM products p JOIN variants v USING(groupcode)
    WHERE p.product_type='Tişört' AND p.target_group='kadin' AND p.age_group='yetiskin'
      AND p.color='Yeşil' AND v.size='L' AND v.snapshot_in_stock=1 AND p.snapshot_price_k<=29999`)
    .all().map(row => row.groupcode).sort((a, b) => compare(b) - compare(a) || a.localeCompare(b));
  assert.ok(expected.length && expected.every(hit => !top.includes(hit)));
  assert.deepEqual(await visualSearch(options), expected.slice(0, 40));
  assert.deepEqual(await visualSearch({ ...options, exclude: ['yesil'] }), []);
  assert.deepEqual(await visualSearch({ code, group: 'erkek' }), []);
  assert.deepEqual(await visualSearch({ code, maxK: 0 }), []);
});

test('reject invalid buffers before launching the encoder', async () => {
  for (const image of ['not bytes', Buffer.alloc(0), Buffer.alloc(6 * 1024 * 1024 + 1)]) {
    await assert.rejects(visualSearch({ image }), { code: 'BAD_IMAGE' });
  }
});

test('invalid, truncated, animated and oversized images fail before inference', { skip: !pillow && 'Yerel Python ortamında Pillow yok' }, async () => {
  const animated = fixture(`Image.new('RGB', (2,2)).save(sys.stdout.buffer, 'PNG', save_all=True,
    append_images=[Image.new('RGB', (2,2), 'red')])`);
  const oversized = fixture(`Image.new('1', (4096,4096)).save(sys.stdout.buffer, 'PNG')`);
  for (const image of [Buffer.from('not an image'), oversized.subarray(0, 20), animated, oversized]) {
    await assert.rejects(visualSearch({ image }), { code: 'BAD_IMAGE' });
  }
});

test('real WebP and re-encoded JPEG: infer T-shirt and exclude the original across formats', { skip: missingModel }, async t => {
  const db = new DatabaseSync(ontology, { readOnly: true });
  t.after(() => db.close());
  const webp = readFileSync(shirt);
  const jpeg = fixture(`Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGB').save(sys.stdout.buffer, 'JPEG', quality=95)`, webp);
  const type = db.prepare('SELECT product_type FROM products WHERE groupcode=?');
  for (const image of [webp, jpeg]) {
    const search = visualSearch({ image });
    await assert.rejects(visualSearch({ image }), /Görsel arama kullanılamıyor/);
    const hits = await search;
    assert.equal(hits[0], 'MP10034');
    assert.ok(!hits.includes(code));
    assert.equal(hits.length, 40);
    assert.ok(hits.every(hit => type.get(hit).product_type === 'Tişört'));
  }
});

test('real PNG: explicit upload type and group override the nearest product', { skip: missingModel }, async t => {
  const db = new DatabaseSync(ontology, { readOnly: true });
  t.after(() => db.close());
  const image = fixture(`Image.open(io.BytesIO(sys.stdin.buffer.read())).save(sys.stdout.buffer, 'PNG')`, readFileSync(shirt));
  const hits = await visualSearch({ image, type: 'Gömlek', group: 'erkek', exclude: ['siyah'] });
  const match = db.prepare(`SELECT 1 FROM products WHERE groupcode=? AND product_type='Gömlek'
    AND target_group='erkek' AND color<>'Siyah'`);
  assert.equal(hits.length, 40);
  assert.ok(hits.every(hit => match.get(hit)));
});
