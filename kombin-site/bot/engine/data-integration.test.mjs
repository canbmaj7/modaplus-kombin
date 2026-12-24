import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Snapshot integration test; build both local databases first. See VERI-KATMANI.md.
const open = (path) => new DatabaseSync(fileURLToPath(new URL(path, import.meta.url)), { readOnly: true });
const taxonomy = open('./taxonomy/taxonomy.sqlite');
const ontology = open('./ontology/ontology.sqlite');
after(() => {
  taxonomy.close();
  ontology.close();
});

test('both generated databases pass SQLite integrity and foreign-key checks', () => {
  for (const db of [taxonomy, ontology]) {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  }
});

test('the checked-in product snapshot covers all products, variants and observed types', () => {
  assert.equal(ontology.prepare('SELECT count(*) AS n FROM products').get().n, 20181);
  assert.equal(ontology.prepare('SELECT count(*) AS n FROM variants').get().n, 82724);
  const types = taxonomy.prepare('SELECT type FROM taxonomy_types ORDER BY type COLLATE BINARY').all();
  const observed = ontology.prepare(`
    SELECT DISTINCT product_type AS type FROM products
    WHERE product_type IS NOT NULL AND product_type <> ''
    ORDER BY product_type COLLATE BINARY
  `).all();
  assert.equal(types.length, 38);
  assert.deepEqual(observed, types);
  const coverage = taxonomy.prepare(`
    SELECT sum(master_products) AS master, sum(csv_products) AS csv,
      sum(csv_variants) AS variants, sum(site_products) AS store
    FROM taxonomy_types
  `).get();
  assert.deepEqual(Object.values(coverage), [20181, 20181, 82724, 20181]);
});

test('ontology policy edges preserve taxonomy provenance and scope', () => {
  const fields = 'anchor_type, slot, candidate_type, source, effective_scope';
  const order = 'ORDER BY anchor_type, slot, candidate_type, source, effective_scope';
  const source = taxonomy.prepare(`SELECT ${fields} FROM taxonomy_anchor_policies ${order}`).all();
  const imported = ontology.prepare(`SELECT ${fields} FROM styling_slot_policies ${order}`).all();
  assert.ok(source.length > 0);
  assert.deepEqual(imported, source);
});

test('product stock and variant stock are not interchangeable', () => {
  const product = ontology.prepare('SELECT snapshot_in_stock FROM product_snapshot WHERE groupcode = ?');
  const variant = ontology.prepare('SELECT snapshot_in_stock FROM variants WHERE groupcode = ? AND size = ?');
  assert.equal(product.get('MP44189').snapshot_in_stock, 1);
  assert.equal(variant.get('MP44189', '36').snapshot_in_stock, 0);
  assert.equal(variant.get('MP48472', 'M').snapshot_in_stock, 1);
  assert.equal(variant.get('MP48472', 'XS').snapshot_in_stock, 0);
});

test('the dress policy maps to two distinct slots with verified snapshot candidates', () => {
  const slot = ontology.prepare(`
    SELECT slot FROM styling_slot_policies
    WHERE anchor_type = ? AND candidate_type = ? AND effective_scope = 'kadin/yetiskin'
  `);
  const shoes = slot.all('Elbise', 'Ayakkabı').map((row) => row.slot);
  const necklaces = slot.all('Elbise', 'Kolye').map((row) => row.slot);
  assert.ok(shoes.length && necklaces.length);
  assert.ok(shoes.some((shoeSlot) => necklaces.some((necklaceSlot) => necklaceSlot !== shoeSlot)));

  const candidate = ontology.prepare(`
    SELECT p.product_type, p.snapshot_price_k FROM products p JOIN variants v USING (groupcode)
    WHERE p.groupcode = ? AND v.size = ? AND v.snapshot_in_stock = 1 AND p.color <> 'Siyah'
  `);
  const shoe = candidate.get('MP11511', '38');
  const necklace = candidate.get('MP46029', 'Standart');
  assert.equal(shoe?.product_type, 'Ayakkabı');
  assert.equal(necklace?.product_type, 'Kolye');
  assert.equal(shoe.snapshot_price_k + necklace.snapshot_price_k, 69998);
});
