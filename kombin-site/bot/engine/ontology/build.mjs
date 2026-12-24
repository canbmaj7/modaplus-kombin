import { createHash } from 'node:crypto';
import { existsSync, linkSync, lstatSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseRows } from '../../../../kombin-api/src/veri.mjs';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SCHEMA = new URL('./schema.sql', import.meta.url);
const DEFAULT_TAXONOMY = fileURLToPath(new URL('../taxonomy/taxonomy.sqlite', import.meta.url));
const DEFAULT_OUT = fileURLToPath(new URL('./ontology.sqlite', import.meta.url));
const INPUTS = {
  csv: 'data/catalog/catalog.csv', json: 'data/catalog/catalog.json',
  site: 'kombin-site/site/public/products.json',
};
const C_V2_SLOTS = [['Elbise', 1, 'footwear', 'Ayakkabı'], ['Elbise', 2, 'jewelry', 'Kolye']];
const C_V2_SCOPE = 'kadin/yetiskin';
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function same(a, b, label) {
  check(JSON.stringify(a) === JSON.stringify(b), `${label}: uyumsuz.`);
}

function kuruş(value) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  check(match, 'Fiyat en çok iki ondalık basamaklı olmalı.');
  const minor = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  check(Number.isSafeInteger(minor), 'Fiyat güvenli tam sayı kuruş aralığında değil.');
  return minor;
}

function productFields(p) {
  return [p.name, p.brand, p.gender, p.product_type, p.category, p.color, p.description,
    p.priceK, p.originalPriceK, p.currency, p.discount_rate, p.season, p.image, p.url];
}

function readCatalogCsv(text) {
  const rows = parseRows(text);
  const columns = rows.next().value;
  const required = ['groupcode', 'item_id', 'size', 'in_stock', 'stock_count', 'name', 'brand',
    'gender', 'product_type', 'category', 'color', 'description', 'price', 'original_price',
    'currency', 'url', 'product_modified_at', 'product_attributes.age_group', 'product_attributes.discount_rate',
    'product_attributes.season', 'product_attributes.image'];
  check(columns && new Set(columns).size === columns.length && required.every((k) => columns.includes(k)), 'Katalog CSV başlığı geçersiz.');
  const at = Object.fromEntries(columns.map((k, i) => [k, i]));
  const products = new Map(), itemIds = new Set();
  for (const row of rows) {
    check(row.length === columns.length, 'Katalog CSV kolon sayısı hatalı.');
    const get = (column) => row[at[column]];
    const p = {
      groupcode: get('groupcode'), name: get('name'), brand: get('brand'), gender: get('gender'),
      product_type: get('product_type'), category: JSON.parse(get('category')), color: get('color'),
      description: get('description'), priceK: kuruş(get('price')), originalPriceK: kuruş(get('original_price')),
      currency: get('currency'), discount_rate: Number(get('product_attributes.discount_rate')),
      season: get('product_attributes.season'), image: get('product_attributes.image'), url: get('url'),
      ageGroup: get('product_attributes.age_group'), modifiedAt: get('product_modified_at'), sizes: new Map(),
    };
    const id = p.groupcode, item = get('item_id'), size = get('size');
    const stockFlag = get('in_stock'), stock = get('stock_count');
    check(/^MP\d+$/.test(id) && item && size && !itemIds.has(item), `Ürün/varyant kimliği geçersiz ya da tekrar ediyor: ${id}.`);
    check(['0', '1'].includes(stockFlag) && /^\d+$/.test(stock) && Number.isSafeInteger(Number(stock)) && (stockFlag === '1') === (Number(stock) > 0), `Varyant stok alanları geçersiz: ${id}.`);
    check(p.name && p.product_type && p.brand && p.color && /^\/urunler\/[^/]+\.webp$/.test(p.image)
      && Array.isArray(p.category) && p.category.length > 0 && p.category.every((c) => typeof c === 'string' && c.trim()), `Ürün alanları geçersiz: ${id}.`);
    check(get('product_attributes.discount_rate') !== '' && Number.isFinite(p.discount_rate), `İndirim oranı geçersiz: ${id}.`);
    check(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(p.modifiedAt), `Katalog değişim zamanı geçersiz: ${id}.`);
    itemIds.add(item);
    const existing = products.get(id);
    if (existing) {
      same([...productFields(existing), existing.ageGroup, existing.modifiedAt], [...productFields(p), p.ageGroup, p.modifiedAt], `CSV varyantları arası ürün alanları ${id}`);
    } else products.set(id, p);
    const variants = (existing ?? p).sizes;
    check(!variants.has(size), `Üründe birden çok aynı beden var: ${id}.`);
    variants.set(size, { item_id: item, size, in_stock: stockFlag === '1', stock_count: Number(stock) });
  }
  check(products.size > 0, 'Katalog CSV boş.');
  return { products, variantCount: itemIds.size };
}

function indexProjection(json, key, label) {
  const rows = JSON.parse(json);
  check(Array.isArray(rows) && rows.length > 0, `${label} boş veya ürün listesi değil.`);
  const indexed = new Map(rows.map((p) => [p[key], p]));
  check(indexed.size === rows.length, `${label} tekrar eden ürün kimliği içeriyor.`);
  return indexed;
}

function validateProjections(products, json, siteJson) {
  const catalog = indexProjection(json, 'groupcode', 'Katalog JSON');
  const site = indexProjection(siteJson, 'code', 'Mağaza JSON');
  same([products.size, products.size], [catalog.size, site.size], 'Ürün sayısı (CSV / katalog JSON / mağaza JSON)');
  for (const [id, csv] of products) {
    const p = catalog.get(id), s = site.get(id);
    check(p && s, `Projeksiyonda ürün eksik: ${id}.`);
    check(typeof p.price === 'number' && typeof p.original_price === 'number' && typeof s.price === 'number', `JSON fiyat türü geçersiz: ${id}.`);
    const pp = { ...p, priceK: kuruş(p.price), originalPriceK: kuruş(p.original_price) };
    same(productFields(csv), productFields(pp), `CSV / katalog JSON ürün alanları ${id}`);
    const variants = [...csv.sizes.values()];
    check(Array.isArray(p.sizes) && p.sizes.length === variants.length, `Katalog JSON varyant sayısı uyumsuz: ${id}.`);
    const seen = new Set();
    for (const v of p.sizes) {
      const cv = csv.sizes.get(v.size);
      check(cv && !seen.has(v.size), `Katalog JSON varyantı eksik veya tekrar ediyor: ${id}.`);
      seen.add(v.size);
      same([cv.item_id, cv.in_stock, cv.stock_count], [v.item_id, v.in_stock, v.stock_count], `CSV / katalog JSON varyant alanları ${id}`);
    }
    const stocked = variants.some((v) => v.in_stock);
    same([stocked, variants.reduce((n, v) => n + v.stock_count, 0)], [p.in_stock, p.stock_count], `Katalog JSON ürün stok özeti ${id}`);
    // The site's category is a navigation bucket, not the catalog category path.
    same([p.product_type, p.gender, p.color, p.name, p.brand, p.description, p.image, p.url, csv.priceK],
      [s.type, s.gender, s.color, s.name, s.brand, s.description, s.image, s.url, kuruş(s.price)], `Katalog / mağaza ürün alanları ${id}`);
    same(csv.originalPriceK > csv.priceK ? csv.originalPriceK : null,
      s.oldPrice === null ? null : kuruş(s.oldPrice), `Mağaza indirimsiz fiyat gösterimi ${id}`);
    check(Array.isArray(s.sizes) && Array.isArray(s.soldOut), `Mağaza beden alanları geçersiz: ${id}.`);
    same([...csv.sizes.keys()].sort(), [...s.sizes].sort(), `Mağaza beden kapsamı ${id}`);
    same(variants.filter((v) => !v.in_stock).map((v) => v.size).sort(), [...s.soldOut].sort(), `Mağaza tükenmiş beden kapsamı ${id}`);
  }
}

function readTaxonomy(path, products) {
  const observed = new Set([...products.values()].map((p) => p.product_type));
  const audienceTypes = new Set([...products.values()]
    .filter((p) => `${p.gender}/${p.ageGroup}` === C_V2_SCOPE).map((p) => p.product_type));
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('BEGIN'); // Read the labels and policies from the same taxonomy snapshot.
    const cols = db.prepare('PRAGMA table_info(taxonomy_types)').all();
    check(cols.filter((c) => c.pk !== 0).length === 1 && cols.some((c) => c.name === 'type' && c.type.toUpperCase() === 'TEXT' && c.pk === 1),
      'Taksonomi sözleşmesi bekleniyor: taxonomy_types(type TEXT PRIMARY KEY, ...).');
    const types = db.prepare('SELECT type FROM taxonomy_types').all().map(({ type }) => type);
    check(types.every((t) => typeof t === 'string' && t.trim()), 'Taksonomi tip etiketleri boş ya da metin değil.');
    const labels = new Set(types);
    const missing = [...observed].filter((t) => !labels.has(t)).sort();
    const extra = types.filter((t) => !observed.has(t)).sort();
    check(!missing.length && !extra.length, `Taksonomi tip kapsamı uyuşmuyor. Eksik: ${missing.join(', ') || '-'}; fazla: ${extra.join(', ') || '-'}.`);
    const policies = db.prepare(`SELECT anchor_type, position, slot, candidate_type, source, effective_scope
      FROM taxonomy_anchor_policies ORDER BY anchor_type COLLATE BINARY, position`).all();
    same(policies.map((p) => [p.anchor_type, p.position, p.slot, p.candidate_type]), C_V2_SLOTS, 'Taksonomi C v2 Elbise politikası');
    check(policies.every((p) => typeof p.source === 'string' && p.source.trim()), 'Taksonomi politika kaynağı boş.');
    check(policies.every((p) => p.effective_scope === C_V2_SCOPE && audienceTypes.has(p.anchor_type) && audienceTypes.has(p.candidate_type)),
      'Taksonomi politika kapsamı C v2 pilotuna veya katalog hedef/yaş grubuna uymuyor.');
    return { types: types.sort(), policies };
  } finally { db.close(); }
}

function populate(db, products, types, policies, metadata) {
  const stmt = (sql) => db.prepare(sql);
  const putMeta = stmt('INSERT INTO ontology_metadata VALUES (?, ?)');
  const putType = stmt('INSERT INTO taxonomy_types VALUES (?)');
  const putColor = stmt('INSERT INTO catalog_colors VALUES (?) ON CONFLICT(label) DO NOTHING');
  const putCategory = stmt('INSERT INTO catalog_categories(parent_id, label, path_json) VALUES (?, ?, ?)');
  const putProduct = stmt(`INSERT INTO products
    (groupcode, product_type, category_id, color, target_group, age_group, brand, name, description,
     catalog_season_label, snapshot_price_k, snapshot_original_price_k, currency, image_path, product_url, catalog_modified_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const putVariant = stmt('INSERT INTO variants VALUES (?, ?, ?, ?, ?)');
  const putPolicy = stmt('INSERT INTO styling_slot_policies VALUES (?, ?, ?, ?, ?, ?)');
  for (const [key, value] of Object.entries(metadata)) putMeta.run(key, value);
  for (const type of types) putType.run(type);
  for (const p of policies) putPolicy.run(p.anchor_type, p.position, p.slot, p.candidate_type, p.source, p.effective_scope);
  const categories = new Map();
  for (const p of products.values()) {
    let categoryId = null;
    for (let i = 0; i < p.category.length; i++) {
      const path = JSON.stringify(p.category.slice(0, i + 1));
      if (!categories.has(path)) categories.set(path, putCategory.run(categoryId, p.category[i], path).lastInsertRowid);
      categoryId = categories.get(path);
    }
    putColor.run(p.color);
    putProduct.run(p.groupcode, p.product_type, categoryId, p.color, p.gender, p.ageGroup, p.brand, p.name,
      p.description, p.season, p.priceK, p.originalPriceK, p.currency, p.image, p.url, p.modifiedAt);
    for (const v of p.sizes.values()) putVariant.run(v.item_id, p.groupcode, v.size, Number(v.in_stock), v.stock_count);
  }
}

function checkDatabase(db, products, variants) {
  const count = (table) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  same([count('products'), count('variants'), count('product_snapshot')], [products, variants, products], 'SQLite ürün/varyant kapsamı');
  const integrity = db.prepare('PRAGMA integrity_check').all().map(({ integrity_check: result }) => result);
  same(integrity, ['ok'], 'SQLite integrity_check');
  check(db.prepare('PRAGMA foreign_key_check').all().length === 0, 'SQLite foreign_key_check başarısız.');
}

function protectOutput(out, inputs, replace) {
  check(out.endsWith('.sqlite'), 'Çıktı uzantısı .sqlite olmalı.');
  check(!inputs.includes(out), 'Çıktı girdi ile aynı dosya olamaz.');
  for (const suffix of ['-wal', '-shm', '-journal']) {
    check(!fsEntry(out + suffix), `SQLite yan dosyası var; aktif/yarım kalmış DB üzerine yazılmadı: ${out + suffix}`);
  }
  const existing = fsEntry(out);
  if (existing) {
    check(existing.isFile() && replace, `Çıktı var; normal dosya ise yeniden üretmek için --replace kullanın: ${out}`);
    check(!inputs.some((input) => realpathSync(input) === realpathSync(out)), 'Çıktı girdi ile aynı dosya olamaz.');
  }
}

function fsEntry(path) {
  try { return lstatSync(path); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export function buildOntology({ root = ROOT, taxonomy = DEFAULT_TAXONOMY, out = DEFAULT_OUT, replace = false } = {}) {
  const paths = Object.fromEntries(Object.entries(INPUTS).map(([k, p]) => [k, resolve(root, p)]));
  taxonomy = resolve(taxonomy);
  out = resolve(out);
  const protectedInputs = [...Object.values(paths), taxonomy];
  check(existsSync(taxonomy), `Taksonomi SQLite eksik: ${taxonomy}. Önce taksonomiyi üretin.`);
  protectOutput(out, protectedInputs, replace);
  const data = Object.fromEntries(Object.entries(paths).map(([k, p]) => [k, readFileSync(p, 'utf8')]));
  const { products, variantCount } = readCatalogCsv(data.csv);
  validateProjections(products, data.json, data.site);
  const { types, policies } = readTaxonomy(taxonomy, products);
  const metadata = {
    catalog_csv: INPUTS.csv, catalog_csv_sha256: sha256(data.csv),
    catalog_json: INPUTS.json, catalog_json_sha256: sha256(data.json),
    store_json: INPUTS.site, store_json_sha256: sha256(data.site),
    taxonomy_contract: 'taxonomy_types(type TEXT PRIMARY KEY) + taxonomy_anchor_policies',
    taxonomy_type_labels_sha256: sha256(JSON.stringify(types)),
    taxonomy_policies_sha256: sha256(JSON.stringify(policies)),
    freshness: 'local_fixture_snapshot_only',
    season_origin: 'catalog_label_assigned_by_product_type',
  };
  const temp = mkdtempSync(join(dirname(out), '.ontology-build-'));
  try {
    const target = join(temp, 'db.sqlite');
    const db = new DatabaseSync(target);
    try {
      db.exec('PRAGMA foreign_keys=ON; BEGIN;');
      db.exec(readFileSync(SCHEMA, 'utf8'));
      populate(db, products, types, policies, metadata);
      checkDatabase(db, products.size, variantCount);
      db.exec('COMMIT;');
    } finally { db.close(); }
    protectOutput(out, protectedInputs, replace);
    if (replace) renameSync(target, out);
    else linkSync(target, out); // Atomic publish without clobbering another build.
  } finally { rmSync(temp, { recursive: true, force: true }); }
  return { out, products: products.size, variants: variantCount, taxonomyTypes: types.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: {
      root: { type: 'string' }, taxonomy: { type: 'string' }, out: { type: 'string' }, replace: { type: 'boolean' },
    } });
    console.log(JSON.stringify(buildOntology(values)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
