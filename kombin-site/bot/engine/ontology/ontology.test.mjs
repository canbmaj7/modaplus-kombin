import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { buildOntology } from './build.mjs';

const FIELDS = ['groupcode', 'item_id', 'size', 'in_stock', 'stock_count', 'name', 'brand',
  'gender', 'product_type', 'category', 'color', 'description', 'price', 'original_price',
  'currency', 'url', 'product_modified_at', 'product_attributes.age_group', 'product_attributes.discount_rate',
  'product_attributes.season', 'product_attributes.image'];
const TYPES = ['Elbise', 'Ayakkabı', 'Kolye'];
const csvEscape = (value) => `"${String(value).replaceAll('"', '""')}"`;

function fixture(t, { taxonomyTypes = TYPES, policy = true, alterStore, alterCsv, wrongTaxonomySchema = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ontology-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, data) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  };
  const taxonomy = join(root, 'taxonomy.sqlite');
  if (taxonomyTypes) {
    const db = new DatabaseSync(taxonomy);
    db.exec(`CREATE TABLE taxonomy_types (type TEXT ${wrongTaxonomySchema ? 'NOT NULL' : 'PRIMARY KEY'});`);
    const putType = db.prepare('INSERT INTO taxonomy_types VALUES (?)');
    for (const type of taxonomyTypes) putType.run(type);
    if (policy) db.exec(`CREATE TABLE taxonomy_anchor_policies (
      id TEXT, anchor_type TEXT, position INTEGER, slot TEXT, candidate_type TEXT, source TEXT,
      effective_scope TEXT, confidence TEXT);
      INSERT INTO taxonomy_anchor_policies VALUES
        ('dress_shoe_necklace_v1','Elbise',1,'footwear','Ayakkabı','Prompt-C-v2-Kivrim.md:7','kadin/yetiskin','catalog_feasibility_only'),
        ('dress_shoe_necklace_v1','Elbise',2,'jewelry','Kolye','Prompt-C-v2-Kivrim.md:7','kadin/yetiskin','catalog_feasibility_only');`);
    db.close();
  }
  const rows = TYPES.map((type, i) => {
    const code = `MP90${i}`;
    const sizes = i === 1 ? [['36', 0], ['38', 3]] : [[i === 0 ? 'M' : 'Standart', 1]];
    return {
      groupcode: code, name: type, brand: 'Test', gender: 'kadin', product_type: type,
      category: ['Kadın', type], color: i === 1 ? 'Siyah' : 'Mavi', description: 'Satır 1, "alıntı"\nSatır 2',
      price: i === 2 ? 0 : 99.99, original_price: 109.9, currency: 'TRY', discount_rate: 9,
      season: 'tum_sezon', image: `/urunler/${i}.webp`, url: `/?urun=${code}`, in_stock: true,
      stock_count: sizes.reduce((n, [, count]) => n + count, 0),
      sizes: sizes.map(([size, stock_count]) => ({ item_id: `${code}-${size}`, size, in_stock: stock_count > 0, stock_count })),
    };
  });
  const variants = rows.flatMap((p) => p.sizes.map((v) => [p.groupcode, v.item_id, v.size,
    Number(v.in_stock), v.stock_count, p.name, p.brand, p.gender, p.product_type, JSON.stringify(p.category),
    p.color, p.description, p.price, p.original_price, p.currency, p.url, '2026-12-22 09:00:00',
    'yetiskin', p.discount_rate, p.season, p.image]));
  alterCsv?.(variants);
  write('data/catalog/catalog.csv', [FIELDS, ...variants].map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n');
  write('data/catalog/catalog.json', JSON.stringify(rows));
  const storefront = rows.map((p) => ({
    code: p.groupcode, name: p.name, brand: p.brand, gender: p.gender, type: p.product_type,
    category: 'aksesuar', color: p.color, description: p.description, price: p.price, oldPrice: p.original_price,
    image: p.image, url: p.url, sizes: p.sizes.map((v) => v.size), soldOut: p.sizes.filter((v) => !v.in_stock).map((v) => v.size),
  }));
  alterStore?.(storefront);
  write('kombin-site/site/public/products.json', JSON.stringify(storefront));
  return { root, taxonomy, out: join(root, 'ontology.sqlite') };
}

test('strict import preserves observed types, category paths, money, size stock and separate policy', (t) => {
  const options = fixture(t);
  const report = buildOntology(options);
  assert.deepEqual(report, { out: options.out, products: 3, variants: 4, taxonomyTypes: 3 });
  const db = new DatabaseSync(options.out, { readOnly: true });
  t.after(() => db.close());
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name GLOB '*user*' OR name GLOB '*event*'").get().n, 0);
  assert.equal(db.prepare("SELECT snapshot_in_stock FROM product_snapshot WHERE groupcode = 'MP901'").get().snapshot_in_stock, 1);
  assert.deepEqual(db.prepare("SELECT size, snapshot_in_stock FROM variants WHERE groupcode = 'MP901' ORDER BY size").all()
    .map((r) => [r.size, r.snapshot_in_stock]), [['36', 0], ['38', 1]]);
  assert.equal(db.prepare("SELECT snapshot_price_k FROM products WHERE groupcode = 'MP901'").get().snapshot_price_k, 9999);
  assert.equal(db.prepare("SELECT snapshot_price_k FROM products WHERE groupcode = 'MP902'").get().snapshot_price_k, 0);
  assert.equal(db.prepare(`SELECT root.label FROM products p JOIN catalog_categories c ON c.id = p.category_id
    JOIN catalog_categories root ON root.id = c.parent_id WHERE p.groupcode = 'MP901'`).get().label, 'Kadın');
  assert.deepEqual(db.prepare('SELECT slot, candidate_type, effective_scope FROM styling_slot_policies ORDER BY position').all()
    .map((r) => [r.slot, r.candidate_type, r.effective_scope]), [['footwear', 'Ayakkabı', 'kadin/yetiskin'], ['jewelry', 'Kolye', 'kadin/yetiskin']]);
});

test('missing taxonomy, wrong schema, missing policy and inexact observed types fail closed', (t) => {
  for (const [options, error] of [
    [{ taxonomyTypes: null }, /Taksonomi SQLite eksik/],
    [{ wrongTaxonomySchema: true }, /Taksonomi sözleşmesi bekleniyor/],
    [{ policy: false }, /no such table: taxonomy_anchor_policies/],
    [{ taxonomyTypes: ['Ayakkabı', 'Elbise', 'kolye'] }, /Eksik: Kolye; fazla: kolye/],
  ]) {
    const paths = fixture(t, options);
    assert.throws(() => buildOntology(paths), error);
    assert.equal(existsSync(paths.out), false);
  }
});

test('CSV or storefront disagreement prevents output', (t) => {
  for (const [options, error] of [
    [{ alterStore: (p) => { p[1].price += 0.01; } }, /Katalog \/ mağaza ürün alanları/],
    [{ alterStore: (p) => { p[1].soldOut = []; } }, /Mağaza tükenmiş beden kapsamı/],
    [{ alterCsv: (r) => { r[1][12] = 90.005; } }, /iki ondalık/],
    [{ alterCsv: (r) => { r[1][3] = 1; } }, /Varyant stok alanları/],
  ]) {
    const paths = fixture(t, options);
    assert.throws(() => buildOntology(paths), error);
    assert.equal(existsSync(paths.out), false);
  }
});

test('existing database is protected; failure does not clobber and rebuild is deterministic', (t) => {
  const paths = fixture(t);
  buildOntology(paths);
  const original = readFileSync(paths.out);
  assert.throws(() => buildOntology(paths), /--replace/);
  assert.throws(() => buildOntology({ ...paths, out: paths.taxonomy, replace: true }), /girdi ile aynı/);
  writeFileSync(paths.out + '-wal', 'sidecar');
  assert.throws(() => buildOntology({ ...paths, replace: true }), /SQLite yan dosyası var/);
  rmSync(paths.out + '-wal');
  const taxonomyDb = new DatabaseSync(paths.taxonomy);
  taxonomyDb.exec("UPDATE taxonomy_anchor_policies SET slot='bag' WHERE slot = 'footwear'");
  assert.throws(() => buildOntology({ ...paths, replace: true }), /Elbise politikası.*uyumsuz/);
  assert.deepEqual(readFileSync(paths.out), original);
  taxonomyDb.exec("UPDATE taxonomy_anchor_policies SET slot='footwear' WHERE slot = 'bag'");
  taxonomyDb.exec("UPDATE taxonomy_anchor_policies SET effective_scope='cocuk/cocuk'");
  assert.throws(() => buildOntology({ ...paths, replace: true }), /pilotuna veya katalog hedef\/yaş grubuna uymuyor/);
  assert.deepEqual(readFileSync(paths.out), original);
  taxonomyDb.exec("UPDATE taxonomy_anchor_policies SET effective_scope='kadin/yetiskin'");
  taxonomyDb.close();
  buildOntology({ ...paths, replace: true });
  assert.deepEqual(readFileSync(paths.out), original);
  assert.ok(!readdirSync(paths.root).some((name) => name.startsWith('.ontology-build-')));
});
