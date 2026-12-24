import { readFileSync } from 'node:fs';
import { parseRows } from '../../../../kombin-api/src/veri.mjs';
import { sizeFamily } from './definitions.mjs';

export const sourcePaths = {
  master: 'data/catalog/catalog.json',
  csv: 'data/catalog/catalog.csv',
  site: 'kombin-site/site/public/products.json',
};
const repoRoot = new URL('../../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, repoRoot), 'utf8');

export function* variantRows(text) {
  const rows = parseRows(text);
  const { value: header } = rows.next();
  if (!header || !['groupcode', 'item_id', 'size'].every((name) => header.includes(name)) ||
      new Set(header).size !== header.length) throw new Error('CSV başlığı geçersiz.');
  let line = 1;
  for (const cells of rows) {
    line++;
    if (cells.length !== header.length) throw new Error(`CSV kayıt ${line}: kolon sayısı farklı.`);
    yield Object.fromEntries(header.map((name, i) => [name, cells[i]]));
  }
}

export function loadCatalogs() {
  return {
    master: JSON.parse(read(sourcePaths.master)),
    csv: variantRows(read(sourcePaths.csv)),
    site: JSON.parse(read(sourcePaths.site)),
  };
}

const text = (value) => typeof value === 'string' && value.trim() !== '';
const missing = (value) => value == null || (Array.isArray(value) && !value.length) ||
  (typeof value === 'string' && value.trim() === '');
const typeState = (value) => value === undefined ? 'absent' : value === null ? 'blank' :
  typeof value !== 'string' ? 'non_text' : text(value) ? 'present' : 'blank';
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const num = (value) => missing(value) ? undefined : Number(value);
const bool = (value) => value === '0' ? false : value === '1' ? true : undefined;
const json = (value) => missing(value) ? undefined : JSON.parse(value);
const attr = (r, name) => r[`product_attributes.${name}`];

function hasSizeCoverage(sizes, expected) {
  if (!Array.isArray(sizes) || sizes.length !== expected.size) return false;
  const actual = new Set(sizes);
  return actual.size === expected.size && actual.isSubsetOf(expected);
}

function index(rows, name, source) {
  if (!Array.isArray(rows) || !rows.length) throw new Error(`${source}: boş veya geçersiz dizi.`);
  const out = new Map();
  for (const row of rows) {
    const id = row?.[name];
    if (!text(id) || out.has(id)) throw new Error(`${source}: eksik veya tekrarlı ${name}.`);
    out.set(id, row);
  }
  return out;
}

const key = (tuple) => JSON.stringify(tuple);
const count = (map, tuple) => map.get(key(tuple)) ?? 0;
const add = (map, tuple, n = 1) => map.set(key(tuple), count(map, tuple) + n);
const lexical = ([a], [b]) => Number(a > b) - Number(a < b);
const rowsOf = (map) => [...map].sort(lexical).map(([k, n]) => [...JSON.parse(k), n]);
const common = ['name', 'brand', 'gender', 'color', 'description', 'url'];
const unknown = ['fabric', 'material', 'style', 'occasion', 'pattern'];

// Yalnız sözlük değerleri ve toplamları döndürür; ürün/beden kimliği DB'ye gitmez.
export function profile({ master, csv, site }) {
  const masters = index(master, 'groupcode', 'master');
  const storefront = index(site, 'code', 'site');
  const variants = new Map(), itemIds = new Set(), masterItemIds = new Set();
  const values = new Map(), quality = new Map(), checks = new Map(), counts = new Map();
  const sizes = new Map(), audienceProducts = new Map(), audienceVariants = new Map(), verifiedAudiences = new Map();
  const typeCoverage = new Map(), masterVariants = new Map(), csvGroupsByType = new Map();
  let siteSizes = 0;

  function check(name, equal) {
    const totals = checks.get(name) ?? [0, 0];
    totals[0]++;
    if (!equal) totals[1]++;
    checks.set(name, totals);
  }
  function compare(prefix, actual, expected, fields) {
    for (const field of fields) check(`${prefix}.${field}`, eq(actual[field], expected[field]));
  }
  function value(source, dimension, raw) {
    if (!missing(raw)) add(values, [source, dimension, typeof raw === 'string' ? raw : key(raw)]);
  }
  function inspect(source, dimension, raw) {
    add(quality, [source, dimension, raw === undefined ? 'absent' : missing(raw) ? 'blank' : 'present']);
  }
  function facet(source, dimension, raw) {
    inspect(source, dimension, raw);
    value(source, dimension, raw);
  }
  function type(source, raw) {
    const state = typeState(raw);
    add(typeCoverage, [source, state]);
    if (state === 'present') value(source, 'product_type', raw);
  }

  for (const p of master) {
    type('master', p.product_type);
    if (text(p.product_type)) add(counts, [p.product_type, 'master_products']);
    for (const k of ['gender', 'category', 'color', 'season', 'age_group']) facet('master', k, p[k]);
    for (const k of unknown) inspect('master', k, p[k]);
    const byId = index(p.sizes, 'item_id', 'master.sizes');
    masterVariants.set(p.groupcode, byId);
    for (const [id, v] of byId) {
      if (masterItemIds.has(id)) throw new Error('master: tekrarlı item_id.');
      masterItemIds.add(id);
      value('master', 'size', v.size);
    }
    check('master.variant.distinct_size', new Set(p.sizes.map((v) => v.size)).size === p.sizes.length);
    check('master.category.type_leaf', Array.isArray(p.category) && p.category.at(-1) === p.product_type);
    check('master.product.in_stock_vs_sizes', p.in_stock === p.sizes.some((v) => v.in_stock));
    check('master.product.stock_count_vs_sizes', p.stock_count === p.sizes.reduce((n, v) => n + v.stock_count, 0));
  }

  for (const p of site) {
    type('site', p.type);
    if (text(p.type)) add(counts, [p.type, 'site_products']);
    for (const k of ['gender', 'color', 'season', 'age_group']) facet('site', k, p[k]);
    facet('site', 'site_section', p.category);
    for (const k of unknown) inspect('site', k, p[k]);
    if (!Array.isArray(p.sizes) || !Array.isArray(p.soldOut)) throw new Error('site: sizes ve soldOut dizileri bekleniyor.');
    for (const size of p.sizes) value('site', 'size', size);
    siteSizes += p.sizes.length;
    check('site.variant.distinct_size', new Set(p.sizes).size === p.sizes.length);
    const m = masters.get(p.code);
    check('site.product.in_master', !!m);
    if (!m) continue;
    compare('site.product', p, m, [...common, 'price', 'image']);
    check('site.product.product_type', eq(m.product_type, p.type));
    check('site.product.old_price', (m.original_price > m.price ? m.original_price : null) === p.oldPrice);
    check('site.product.sizes', eq(m.sizes.map((v) => v.size), p.sizes));
    check('site.product.sold_out', eq(m.sizes.filter((v) => !v.in_stock).map((v) => v.size), p.soldOut));
  }

  for (const r of csv) {
    if (!text(r.groupcode) || !text(r.item_id) || itemIds.has(r.item_id)) throw new Error('csv: eksik groupcode veya eksik/tekrarlı item_id.');
    itemIds.add(r.item_id);
    type('csv', r.product_type);
    if (text(r.product_type)) {
      add(counts, [r.product_type, 'csv_variants']);
      if (!csvGroupsByType.has(r.product_type)) csvGroupsByType.set(r.product_type, new Set());
      csvGroupsByType.get(r.product_type).add(r.groupcode);
    }
    for (const k of ['gender', 'color', 'size']) facet('csv', k, r[k]);
    const category = json(r.category), season = attr(r, 'season'), age = attr(r, 'age_group');
    const allSizes = json(attr(r, 'product_size'));
    facet('csv', 'category', category);
    facet('csv', 'season', season);
    facet('csv', 'age_group', age);
    for (const k of unknown) inspect('csv', k, attr(r, k) ?? r[k]);
    const group = variants.get(r.groupcode) ?? { byItem: new Map(), ages: new Set(), types: new Set(), audiences: new Map(), completeAudience: true };
    variants.set(r.groupcode, group);
    group.byItem.set(r.item_id, [r.size, allSizes]);
    group.ages.add(age);
    group.types.add(r.product_type);
    if (text(r.product_type) && text(r.gender) && text(r.size)) {
      add(sizes, [r.product_type, r.gender, r.size, sizeFamily(r.product_type, r.size)]);
    }
    if (text(r.product_type) && text(r.gender) && text(age)) {
      const audience = [r.product_type, r.gender, age];
      add(audienceVariants, audience);
      group.audiences.set(key(audience), audience);
    } else group.completeAudience = false;
    check('csv.variant.colors_mirror', eq(json(attr(r, 'colors')), [r.color]));
    check('csv.variant.product_color_mirror', attr(r, 'product_color') === r.color);
    check('csv.variant.product_size_contains_size', Array.isArray(allSizes) && allSizes.includes(r.size));
    const m = masters.get(r.groupcode);
    check('csv.variant.product_in_master', !!m);
    if (!m) continue;
    compare('csv.variant', {
      ...r, category, season, price: num(r.price), original_price: num(r.original_price),
      image: attr(r, 'image'), discount_rate: num(attr(r, 'discount_rate')),
    }, m, [...common, 'currency', 'product_type', 'category', 'season', 'price', 'original_price', 'image', 'discount_rate']);
    const v = masterVariants.get(r.groupcode).get(r.item_id);
    check('csv.variant.item_in_master_product', !!v);
    if (!v) continue;
    compare('csv.variant', { ...r, in_stock: bool(r.in_stock), stock_count: num(r.stock_count) }, v, ['size', 'in_stock', 'stock_count']);
  }

  if (!itemIds.size) throw new Error('csv: katalog varyantı yok.');
  for (const [type, groups] of csvGroupsByType) add(counts, [type, 'csv_products'], groups.size);
  for (const [code, group] of variants) {
    const m = masters.get(code), s = storefront.get(code);
    check('csv.product.in_master', !!m);
    check('csv.product.in_site', !!s);
    check('csv.product.consistent_age_group', group.ages.size === 1);
    check('csv.product.consistent_product_type', group.types.size === 1);
    const csvSizes = [...group.byItem.values()];
    const rawSizes = csvSizes.map(([size]) => size);
    const sizeSet = new Set(rawSizes);
    const distinctSizes = sizeSet.size === rawSizes.length;
    check('csv.product.distinct_size', distinctSizes);
    for (const [, allSizes] of csvSizes) check('csv.variant.product_size_mirror_list', eq(allSizes, rawSizes));
    const completeVariants = m && s && distinctSizes && group.byItem.size === m.sizes.length &&
      m.sizes.every(({ item_id, size }) => text(size) && group.byItem.get(item_id)?.[0] === size) &&
      hasSizeCoverage(s.sizes, sizeSet) && csvSizes.every(([, allSizes]) => hasSizeCoverage(allSizes, sizeSet));
    for (const row of group.audiences.values()) {
      add(audienceProducts, row);
      const [type, gender] = row;
      if (completeVariants && group.completeAudience && group.audiences.size === 1 &&
          m.product_type === type && m.gender === gender && s.type === type && s.gender === gender) {
        add(verifiedAudiences, row);
      }
    }
  }
  for (const p of master) {
    const group = variants.get(p.groupcode);
    check('master.product.in_csv', !!group);
    check('master.product.in_site', storefront.has(p.groupcode));
    for (const v of p.sizes) check('master.variant.in_csv', group?.byItem.has(v.item_id));
  }
  for (const p of site) check('site.product.in_csv', variants.has(p.code));

  const types = new Set([...master.map((p) => p.product_type).filter(text), ...csvGroupsByType.keys()]);
  const columns = ['master_products', 'csv_products', 'csv_variants', 'site_products'];
  return {
    sources: [
      ['master', sourcePaths.master, masters.size, masters.size, masterItemIds.size],
      ['csv', sourcePaths.csv, itemIds.size, variants.size, itemIds.size],
      ['site', sourcePaths.site, storefront.size, storefront.size, siteSizes],
    ],
    overlap: [...masters.keys()].filter((code) => variants.has(code) && storefront.has(code)).length,
    typeCounts: [...types].sort().map((type) => [type, ...columns.map((column) => count(counts, [type, column]))]),
    values: rowsOf(values),
    quality: rowsOf(quality),
    checks: [...checks].sort(lexical).map(([name, [compared, mismatches]]) => [name, compared, mismatches]),
    typeCoverage: Object.keys(sourcePaths).flatMap((source) => ['present', 'absent', 'blank', 'non_text'].map((state) =>
      [source, state, count(typeCoverage, [source, state])])),
    sizes: rowsOf(sizes),
    audiences: rowsOf(audienceProducts).map(([type, gender, age, products]) => [
      type, gender, age, products, count(audienceVariants, [type, gender, age]), count(verifiedAudiences, [type, gender, age]),
    ]),
  };
}
