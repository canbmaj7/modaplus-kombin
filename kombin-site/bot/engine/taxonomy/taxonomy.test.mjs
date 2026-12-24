import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { verifyDatabase, writeTaxonomy } from './build.mjs';
import { loadCatalogs, profile, variantRows } from './catalog.mjs';
import { aliasKey, sizeFamily } from './definitions.mjs';

let data, db;
before(() => {
  data = profile(loadCatalogs());
  db = new DatabaseSync(':memory:');
  writeTaxonomy(db, data);
});
after(() => db?.close());

const rows = (sql, ...args) => db.prepare(sql).all(...args).map((r) => ({ ...r }));

test('üç kaynağın tüm ürünleri ve bedenleri örtüşür', () => {
  assert.deepEqual(rows('SELECT source, records, products, variants FROM taxonomy_sources ORDER BY source'), [
    { source: 'csv', records: 82724, products: 20181, variants: 82724 },
    { source: 'master', records: 20181, products: 20181, variants: 82724 },
    { source: 'site', records: 20181, products: 20181, variants: 82724 },
  ]);
  assert.equal(rows("SELECT value FROM taxonomy_meta WHERE key = 'three_source_product_overlap'")[0].value, 20181);
  assert.equal(rows('SELECT COUNT(*) AS n FROM taxonomy_checks')[0].n, 50);
  assert.deepEqual(rows('SELECT name, mismatches FROM taxonomy_checks WHERE mismatches > 0'), []);
  verifyDatabase(db);
});

test('ham tip sözleşmesi gözlenen etiketleri bozmadan verir', () => {
  assert.equal(rows('SELECT COUNT(*) AS n FROM taxonomy_types')[0].n, 38);
  assert.deepEqual(rows('SELECT * FROM taxonomy_types WHERE type = ?', 'Sandalet & Terlik'), [{
    type: 'Sandalet & Terlik', master_products: 1923, csv_products: 1923, csv_variants: 12292, site_products: 1923,
  }]);
  assert.equal(rows('SELECT SUM(records) AS n FROM taxonomy_missing_types')[0].n, 0);
  assert.equal(rows('SELECT COUNT(*) AS n FROM taxonomy_slot_types')[0].n, 38);
  assert.deepEqual(rows("SELECT dimension, state, records FROM taxonomy_quality WHERE source = 'csv' AND dimension IN ('fabric','material','style') ORDER BY dimension"), [
    { dimension: 'fabric', state: 'blank', records: 82724 },
    { dimension: 'material', state: 'blank', records: 82724 },
    { dimension: 'style', state: 'absent', records: 82724 },
  ]);
});

test('eksik, bozuk ve yalnız site etiketleri ham tip olarak yaratılmaz', () => {
  // Aynı birebir sözleşmeyle en küçük kurgu; ürün adı metninden tip çıkarılmaz.
  const types = [undefined, ' ', 7, ' Ham Tip '];
  const master = types.map((product_type, i) => ({
    groupcode: `P${i}`, product_type, name: 'Elbise', in_stock: false, stock_count: 0,
    sizes: [{ item_id: `V${i}`, size: 'Standart', in_stock: false, stock_count: 0 }],
  }));
  const csv = types.map((product_type, i) => ({ groupcode: `P${i}`, product_type, item_id: `V${i}`, size: 'Standart' }));
  const site = types.map((type, i) => ({ code: `P${i}`, type: i === 0 ? 'Sadece Site' : type, sizes: ['Standart'], soldOut: ['Standart'] }));
  const p = profile({ master, csv, site });
  assert.deepEqual(p.typeCounts, [[' Ham Tip ', 1, 1, 1, 1]]);
  assert.deepEqual(p.typeCoverage.filter(([source]) => source === 'master'), [
    ['master', 'present', 1], ['master', 'absent', 1], ['master', 'blank', 1], ['master', 'non_text', 1],
  ]);
  assert.deepEqual(p.checks.find(([name]) => name === 'site.product.product_type'), ['site.product.product_type', 4, 1]);
});

test('tam eşleşen Türkçe tip ifadeleri ile belirsiz ifadeler ayrıdır', () => {
  const get = (phrase) => rows('SELECT type, confidence FROM taxonomy_aliases WHERE alias_key = ?', aliasKey(phrase));
  assert.deepEqual(get('  AYAKKABI '), [{ type: 'Ayakkabı', confidence: 'observed_label' }]);
  assert.deepEqual(get('KOT   PANTOLON'), [{ type: 'Jean', confidence: 'human_lexical_unvalidated' }]);
  for (const phrase of ['kot', 'aksesuar', 'takı', 'spor ayakkabı']) {
    assert.deepEqual(get(phrase), []);
    assert.equal(rows('SELECT COUNT(*) AS n FROM taxonomy_ambiguous_phrases WHERE alias_key = ?', aliasKey(phrase))[0].n, 1);
  }
});

test('aynı rakam tip bağlamında farklı beden ailesidir', () => {
  assert.equal(sizeFamily('Jean', '36'), 'trouser_number');
  assert.equal(sizeFamily('Ayakkabı', '36'), 'shoe_number');
  assert.equal(sizeFamily('Kemer', '95'), 'belt_number');
  assert.equal(sizeFamily('Elbise', '4-5 Yaş'), 'child_age');
  assert.equal(sizeFamily('Kolye', 'Standart'), 'standard');
  assert.equal(sizeFamily('Tişört', '36'), 'unknown');
  assert.equal(rows('SELECT SUM(variants) AS n FROM taxonomy_type_sizes')[0].n, 82724);
});

test('pilot yalnız kanıtlı kapsamda, iki slot birden etkinleşir', () => {
  assert.deepEqual(rows('SELECT anchor_type, slot, candidate_type, effective_scope FROM taxonomy_anchor_policies ORDER BY position'), [
    { anchor_type: 'Elbise', slot: 'footwear', candidate_type: 'Ayakkabı', effective_scope: 'kadin/yetiskin' },
    { anchor_type: 'Elbise', slot: 'jewelry', candidate_type: 'Kolye', effective_scope: 'kadin/yetiskin' },
  ]);
  assert.deepEqual(rows("SELECT products FROM taxonomy_type_audiences WHERE type = 'Kolye' AND age_group = 'cocuk'"), []);
  const noNecklaces = data.audiences.filter(([type, gender]) => !(type === 'Kolye' && gender === 'kadin'));
  const fixture = new DatabaseSync(':memory:');
  try {
    assert.equal(writeTaxonomy(fixture, { ...data, audiences: noNecklaces }).policyEdges, 0);
    assert.equal(fixture.prepare('SELECT COUNT(*) AS n FROM taxonomy_anchor_policies').get().n, 0);
    verifyDatabase(fixture);
  } finally { fixture.close(); }
});

function dressProjection(groupcode = 'P1') {
  const item = { product_type: 'Elbise', gender: 'kadin' };
  const sizes = ['M', 'S'];
  return {
    master: [{ ...item, groupcode, in_stock: false, stock_count: 0, sizes: sizes.map((size) => ({
      item_id: `${groupcode}-${size}`, size, in_stock: false, stock_count: 0,
    })) }],
    csv: sizes.map((size) => ({
      ...item, groupcode, item_id: `${groupcode}-${size}`, size, in_stock: '0', stock_count: '0',
      'product_attributes.age_group': 'yetiskin', 'product_attributes.product_size': JSON.stringify(sizes),
    })),
    site: [{ code: groupcode, type: 'Elbise', gender: 'kadin', sizes, soldOut: sizes }],
  };
}

const dressAudience = (products, variants, verified) => [['Elbise', 'kadin', 'yetiskin', products, variants, verified]];
const checkByName = (result, name) => result.checks.find(([key]) => key === name);

test('tam CSV varyant ve mağaza beden kapsamı hedef grup kanıtıdır', () => {
  const result = profile(dressProjection());
  assert.deepEqual(result.audiences, dressAudience(1, 2, 1));
  assert.deepEqual(checkByName(result, 'master.variant.in_csv'), ['master.variant.in_csv', 2, 0]);
});

test('hedef grup alanı eksik CSV varyantı pilot kanıtını engeller', () => {
  const fixture = dressProjection();
  delete fixture.csv[1].gender;
  assert.deepEqual(profile(fixture).audiences, dressAudience(1, 1, 0));
});

test('CSV satırı tümüyle eksikse kalan varyant pilot kanıtı sayılmaz', () => {
  const fixture = dressProjection();
  fixture.csv.pop();
  fixture.csv[0]['product_attributes.product_size'] = '["M"]';
  const result = profile(fixture);
  assert.deepEqual(checkByName(result, 'master.variant.in_csv'), ['master.variant.in_csv', 2, 1]);
  assert.deepEqual(result.audiences, dressAudience(1, 1, 0));
});

test('CSV item_id başka ürüne bağlanırsa iki ürün de pilot kanıtı sayılmaz', () => {
  const fixture = dressProjection(), other = dressProjection('P2');
  fixture.csv[1].groupcode = 'P2';
  other.csv[1].groupcode = 'P1';
  const result = profile({
    master: [...fixture.master, ...other.master], csv: [...fixture.csv, ...other.csv], site: [...fixture.site, ...other.site],
  });
  assert.deepEqual(checkByName(result, 'csv.variant.item_in_master_product'), ['csv.variant.item_in_master_product', 4, 2]);
  assert.deepEqual(result.audiences, dressAudience(2, 4, 0));
  assert.deepEqual(checkByName(result, 'master.variant.in_csv'), ['master.variant.in_csv', 4, 2]);
});

test('CSV item_id doğru üründe ama yanlış bedene bağlıysa pilot kanıtı sayılmaz', () => {
  const fixture = dressProjection();
  [fixture.csv[0].item_id, fixture.csv[1].item_id] = [fixture.csv[1].item_id, fixture.csv[0].item_id];
  const result = profile(fixture);
  assert.deepEqual(result.audiences, dressAudience(1, 2, 0));
  assert.deepEqual(checkByName(result, 'csv.variant.size'), ['csv.variant.size', 2, 2]);
  assert.deepEqual(checkByName(result, 'master.variant.in_csv'), ['master.variant.in_csv', 2, 0]);
});

test('mağaza beden kapsamı farklıysa ürün pilot kanıtı sayılmaz', () => {
  const fixture = dressProjection();
  fixture.site[0].sizes = ['M', 'L'];
  const result = profile(fixture);
  assert.deepEqual(result.audiences, dressAudience(1, 2, 0));
  assert.deepEqual(checkByName(result, 'site.product.sizes'), ['site.product.sizes', 1, 1]);
});

test('CSV beden listesi varyantlarla uyuşmazsa ürün pilot kanıtı sayılmaz', () => {
  const fixture = dressProjection();
  fixture.csv[0]['product_attributes.product_size'] = '["M","L"]';
  const result = profile(fixture);
  assert.deepEqual(result.audiences, dressAudience(1, 2, 0));
  assert.deepEqual(checkByName(result, 'csv.variant.product_size_mirror_list'), ['csv.variant.product_size_mirror_list', 2, 1]);
});

test('CSV hazırlayıcı Türkçe, CRLF, hücre içi satır ve çift tırnağı korur', () => {
  assert.deepEqual([...variantRows('\uFEFFgroupcode,item_id,size,note\r\nP1,V1,Standart,"a,b\n""ç"""\r\n')], [
    { groupcode: 'P1', item_id: 'V1', size: 'Standart', note: 'a,b\n"ç"' },
  ]);
  assert.throws(() => [...variantRows('groupcode,item_id,size\nP1,V1')], /kolon sayısı/);
});
