// ModaPlus / Kıvrım — B. Node 24+, ESM, no dependencies.
// All access is server-side. Do not log API headers or raw profile events.
const DEFAULT_URL = 'http://localhost:8080/api/v1';
const PRODUCT_TTL = 60_000, PROFILE_TTL = 300_000;
const CODE = /^MP[0-9]{1,25}$/;
const USER = /^[A-Za-z0-9_-]{1,80}$/;
const GROUPS = new Set(['kadin', 'erkek', 'cocuk', 'unisex']);
const DAY = 86_400_000;
const EVENT_NAMES = [
  'purchase', 'order_return', 'item_added_to_wishlist',
  'product_detail_page_view', 'item_removed_from_wishlist',
];

const emptyProfile = () => ({ colors: [], support: {}, source: 'context' });
const norm = value => String(value).trim().toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = value => structuredClone(value);

export class DataError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'DataError';
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}
const bad = message => new DataError('DATA_BAD_REQUEST', message);
const down = (message, status) => new DataError('DATA_DOWN', message, status);
const need = (condition, message) => { if (!condition) throw bad(message); };
const safeField = s => typeof s === 'string' && s.trim().length > 0 &&
  s.length <= 120 && !/[\[\]|*\x00-\x1f\x7f]/.test(s);
const dedup = list => [...new Set(list)];

function strings(values, label, validate = safeField) {
  need(Array.isArray(values) && values.every(validate), 'Geçersiz ' + label + '.');
  return dedup(values.map(s => s.trim()));
}
function filter(field, op, values) {
  return '[' + field + '][' + op + '][' + values.join('||') + ']';
}
function priceK(price) {
  const k = Math.round(price * 100);
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || !Number.isSafeInteger(k))
    throw down('Geçersiz katalog fiyatı.');
  return k;
}

// Fail closed on malformed API records; never turn broken responses into empty stock.
function validateProduct(p) {
  if (!isObject(p) || !CODE.test(p.groupcode ?? '') ||
      !['name','description','product_type','color','gender','season'].every(k => typeof p[k] === 'string') ||
      typeof p.in_stock !== 'boolean' || !Array.isArray(p.sizes) ||
      !p.sizes.every(s => isObject(s) && typeof s.item_id === 'string' &&
        typeof s.size === 'string' && typeof s.in_stock === 'boolean' &&
        Number.isSafeInteger(s.stock_count) && s.stock_count >= 0))
    throw down('Katalog ürün biçimi beklenenden farklı.');
  priceK(p.price);
  // Retain actual sizes and all catalog attributes. Inconsistent stock fails closed.
  const sizes = p.sizes.map(s => ({ ...s, in_stock: p.in_stock && s.in_stock && s.stock_count > 0 }));
  return { ...p, sizes, in_stock: p.in_stock && sizes.some(s => s.in_stock) };
}
function pageOf(body) {
  if (!isObject(body) || !Array.isArray(body.data) ||
      !Number.isSafeInteger(body.total) || body.total < body.data.length)
    throw down('Katalog liste yanıtı geçersiz.');
  return { products: body.data.map(validateProduct), total: body.total };
}

class TTLCache {
  constructor(ttl, max, now) { this.ttl = ttl; this.max = max; this.now = now; this.map = new Map(); }
  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expiry <= this.now()) { this.map.delete(key); return undefined; }
    this.map.delete(key); this.map.set(key, hit);
    return clone(hit.value);
  }
  set(key, value) {
    this.map.delete(key);
    this.map.set(key, { expiry: this.now() + this.ttl, value: clone(value) });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
  delete(key) { this.map.delete(key); }
}

/** Internal profile scorer. Pure computation: no network, no logging. */
export function profileFromHistory(events, products) {
  if (!isObject(events)) return emptyProfile();
  const byCode = new Map(products.map(p => [p.groupcode, p]));
  const prepared = Object.fromEntries(EVENT_NAMES.map(name => [
    name, (Array.isArray(events[name]) ? events[name] : [])
      .filter(e => isObject(e) && CODE.test(e.product_id ?? '') && Number.isFinite(Date.parse(e.timestamp)))
      .map(e => ({ ...e, ts: Date.parse(e.timestamp) })),
  ]));
  const all = Object.values(prepared).flat();
  if (!all.length) return emptyProfile();
  const newest = Math.max(...all.map(e => e.ts));
  const gifts = new Set(all.filter(e => e.is_gift === true || e.is_gift === '1' || e.is_gift === 1).map(e => e.product_id));
  const isGift = e => e.is_gift === true || e.is_gift === '1' || e.is_gift === 1;
  const orderKey = e => JSON.stringify([e.event_group_id, e.product_id]);
  const hasOrder = e => typeof e.event_group_id === 'string' && e.event_group_id.trim() !== '';
  // Match exact order/product pairs, not brands or all purchases of the same color.
  const returns = new Set(prepared.order_return.filter(hasOrder).map(orderKey));
  const ambiguousReturns = new Set(prepared.order_return.filter(e => !hasOrder(e)).map(e => e.product_id));
  const returnedProducts = new Set(prepared.order_return.map(e => e.product_id));
  const removedAt = new Map();
  for (const e of prepared.item_removed_from_wishlist)
    removedAt.set(e.product_id, Math.max(removedAt.get(e.product_id) ?? -Infinity, e.ts));
  const strongest = new Map();
  function add(e, weight) {
    if (!byCode.has(e.product_id)) return;
    const old = strongest.get(e.product_id);
    // Select strongest valid event type first; latest occurrence breaks ties.
    if (!old || weight > old.weight || (weight === old.weight && e.ts > old.ts))
      strongest.set(e.product_id, { weight, ts: e.ts });
  }
  for (const e of prepared.purchase) {
    if (!isGift(e) && hasOrder(e) && !returns.has(orderKey(e)) && !ambiguousReturns.has(e.product_id)) add(e, 4);
  }
  for (const e of prepared.item_added_to_wishlist) {
    if (!gifts.has(e.product_id) && !returnedProducts.has(e.product_id) &&
        e.ts > (removedAt.get(e.product_id) ?? -Infinity)) add(e, 2);
  }
  for (const e of prepared.product_detail_page_view) {
    if (!gifts.has(e.product_id) && !returnedProducts.has(e.product_id)) add(e, 1);
  }
  const colors = new Map();
  for (const [code, evidence] of strongest) {
    const color = byCode.get(code)?.color?.trim();
    if (!color || ['unknown','bilinmiyor','belirsiz'].includes(norm(color))) continue;
    const key = norm(color);
    const entry = colors.get(key) ?? { color, score: 0, support: 0 };
    entry.score += evidence.weight * (newest - evidence.ts > 30 * DAY ? 0.5 : 1);
    entry.support++;
    colors.set(key, entry);
  }
  const top = [...colors.values()].filter(e => e.support >= 2)
    .sort((a,b) => b.score - a.score || b.support - a.support || a.color.localeCompare(b.color, 'tr'))
    .slice(0, 2);
  if (!top.length) return emptyProfile();
  return { colors: top.map(e => e.color), support: Object.fromEntries(top.map(e => [e.color,e.support])), source: 'history' };
}

/** Factory for isolated tests/diagnostics. App imports exactly 3 functions from index.mjs. */
export function createDataClient({
  baseUrl = process.env.DATA_API_URL?.trim() || DEFAULT_URL,
  apiKey = process.env.DATA_API_KEY ?? '',
  fetchImpl = globalThis.fetch,
  timeoutMs = 2500,
  profileTimeoutMs = 2500,
  now = Date.now,
} = {}) {
  let base;
  try {
    const url = new URL(baseUrl);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new Error();
    base = url.href.replace(/\/+$/, '');
  } catch { throw bad('DATA_API_URL geçersiz.'); }
  need(typeof apiKey === 'string' && !/[\r\n]/.test(apiKey), 'DATA_API_KEY geçersiz.');
  need(typeof fetchImpl === 'function' && Number.isSafeInteger(timeoutMs) && timeoutMs > 0 &&
    Number.isSafeInteger(profileTimeoutMs) && profileTimeoutMs > 0, 'Veri istemcisi ayarı geçersiz.');
  const products = new TTLCache(PRODUCT_TTL, 1000, now);
  const searches = new TTLCache(PRODUCT_TTL, 256, now);
  const profiles = new TTLCache(PROFILE_TTL, 100, now);
  let searchGeneration = 0;
  const invalidateSearches = () => { searchGeneration++; searches.map.clear(); };

  async function call(path, { query, body, allow404 = false, deadline } = {}) {
    if (deadline?.aborted) throw down('Veri API bağlantısı veya zaman aşımı.');
    const qs = query ? '?' + new URLSearchParams(query).toString() : '';
    const headers = { Accept: 'application/json' };
    if (apiKey) headers['x-api-key'] = apiKey;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = deadline ? AbortSignal.any([timeout, deadline]) : timeout;
    let response;
    try {
      response = await fetchImpl(base + path + qs, {
        method: body === undefined ? 'GET' : 'POST', headers, signal,
        redirect: 'error', ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { throw down('Veri API bağlantısı veya zaman aşımı.'); }
    if (signal.aborted) throw down('Veri API bağlantısı veya zaman aşımı.');
    if (response.status === 404 && allow404) return null;
    if ([401,403].includes(response.status)) throw new DataError('DATA_AUTH', 'Veri API yetkisi doğrulanamadı.', response.status);
    if (response.status === 400) throw new DataError('DATA_BAD_REQUEST', 'Veri API isteği geçersiz.', 400);
    if (!response.ok) throw down('Veri API hizmeti kullanılamıyor.', response.status);
    let result;
    try { result = await response.json(); }
    catch {
      if (signal.aborted) throw down('Veri API bağlantısı veya zaman aşımı.');
      throw down('Veri API JSON yanıtı geçersiz.');
    }
    if (signal.aborted) throw down('Veri API bağlantısı veya zaman aşımı.');
    return result;
  }

  async function lookupCodes(codes, { fresh = false, deadline } = {}) {
    const requested = strings(codes, 'ürün kodu', s => typeof s === 'string' && CODE.test(s));
    need(typeof fresh === 'boolean', 'Geçersiz fresh seçeneği.');
    if (!requested.length) return [];
    const result = new Map();
    const missing = [];
    for (const code of requested) {
      const cached = fresh ? undefined : products.get(code);
      if (cached) result.set(code, cached); else missing.push(code);
    }
    // Small URL-safe batches; the API limits lists to 500 records.
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      const page = pageOf(await call('/catalog/products', {
        query: { filter: filter('groupcode','=',batch), limit: batch.length }, deadline,
      }));
      const wanted = new Set(batch);
      for (const p of page.products) {
        if (!wanted.has(p.groupcode)) continue;
        products.set(p.groupcode, p);
        result.set(p.groupcode, p);
      }
      for (const code of batch) if (!result.has(code)) products.delete(code);
    }
    return requested.flatMap(code => result.has(code) ? [clone(result.get(code))] : []);
  }

  async function byCodes(codes, { fresh = false } = {}) {
    if (fresh !== true || (Array.isArray(codes) && !codes.length)) return lookupCodes(codes, {fresh});
    // Searches may already be in flight while stock is refreshed. Do not retain
    // snapshots from before or during a forced check, even when it fails.
    invalidateSearches();
    try { return await lookupCodes(codes, {fresh}); }
    finally { invalidateSearches(); }
  }

  async function search({ q = null, types = [], groups = [], size = null, maxK = null, exclude = [] } = {}) {
    const t = strings(types, 'ürün tipi');
    const g = strings(groups, 'hedef grup', s => typeof s === 'string' && GROUPS.has(s));
    const x = strings(exclude, 'hariç ürün kodu', s => typeof s === 'string' && CODE.test(s));
    need(q === null || (typeof q === 'string' && q.trim().length > 0 && q.length <= 200 && !/[\x00-\x1f\x7f]/.test(q)), 'Geçersiz ürün araması.');
    need(size === null || safeField(size), 'Geçersiz beden.');
    need(maxK === null || (Number.isSafeInteger(maxK) && maxK >= 0), 'Bütçe kuruş olarak negatif olmayan tam sayı olmalı.');
    const key = JSON.stringify([q,t,g,size,maxK,x]);
    const cached = searches.get(key);
    if (cached !== undefined) return cached;
    const generation = searchGeneration;
    const predicates = ['[in_stock][=][1]'];
    if (t.length) predicates.push(filter('product_type','=',t));
    if (g.length) predicates.push(filter('gender','=',g));
    if (size !== null) predicates.push(filter('size_in_stock','=',[size.trim()]));
    if (maxK !== null) predicates.push(filter('price','<=',[(maxK / 100).toFixed(2)]));
    if (x.length) predicates.push(filter('groupcode','!=',x));
    const query = { filter: predicates.join('*'), ...(q !== null ? {q:q.trim()} : {}) };
    const first = pageOf(await call('/catalog/products', {query:{...query,limit:60}}));
    const candidates = [...first.products];
    if (first.total > first.products.length) {
      const cheap = pageOf(await call('/catalog/products', {query:{...query,sort:'price:asc',limit:12}}));
      candidates.push(...cheap.products);
    }
    // Recheck hard constraints locally, even if upstream filtering changes.
    const excluded = new Set(x), typesNorm = new Set(t.map(norm)), groupsNorm = new Set(g.map(norm));
    const seen = new Set(), result = [];
    for (const p of candidates) {
      if (seen.has(p.groupcode) || excluded.has(p.groupcode) || !p.in_stock) continue;
      if (t.length && !typesNorm.has(norm(p.product_type))) continue;
      if (g.length && !groupsNorm.has(norm(p.gender))) continue;
      if (maxK !== null && priceK(p.price) > maxK) continue;
      if (!p.sizes.some(s => s.in_stock && s.stock_count > 0 && (size === null || norm(s.size) === norm(size)))) continue;
      seen.add(p.groupcode);
      result.push(p);
    }
    // Search snapshots must not overwrite independently refreshed byCodes rows.
    if (generation === searchGeneration) searches.set(key, result);
    return clone(result);
  }

  async function getProfile(userId) {
    // A is responsible for the per-session personalize === true gate; B never sees it.
    // Independently verify gdpr_optin every time, including profile cache hits.
    if (typeof userId !== 'string' || !USER.test(userId)) return emptyProfile();
    try {
      const deadline = AbortSignal.timeout(profileTimeoutMs);
      const consent = await call('/users/' + encodeURIComponent(userId) + '/attributes',
        { query:{fields:'gdpr_optin'}, allow404:true, deadline });
      if (consent?.gdpr_optin !== true) {
        profiles.delete(userId);
        return emptyProfile();
      }
      const cached = profiles.get(userId);
      if (cached) return cached;
      const result = await call('/user/profile', {
        body: {
          identifiers:{uuid:userId}, attributes:[],
          events:{wanted:EVENT_NAMES.map(event_name => ({
            event_name, params:['product_id','event_group_id','is_gift'],
          }))},
        },
        allow404:true, deadline,
      });
      if (!isObject(result?.events)) return emptyProfile();
      // A single bulk catalog lookup for at most 20 distinct recent products.
      const recent = EVENT_NAMES.flatMap(n => Array.isArray(result.events[n]) ? result.events[n] : [])
        .filter(e => isObject(e) && CODE.test(e.product_id ?? '') && Number.isFinite(Date.parse(e.timestamp)))
        .sort((a,b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
      const codes = dedup(recent.map(e => e.product_id)).slice(0,20);
      const profile = profileFromHistory(result.events, await lookupCodes(codes, {deadline}));
      // Cache derived colors/support only, never raw event payloads or attributes.
      if (deadline.aborted) return emptyProfile();
      profiles.set(userId, profile);
      return clone(profile);
    } catch {
      profiles.delete(userId);
      return emptyProfile();
    }
  }

  // Diagnostic-only helpers — app-facing index exports only the agreed contract.
  async function health() { return call('/health'); }
  async function listProductTypes() {
    let offset = 0;
    const values = [];
    do {
      const body = await call('/catalog/attributes/product_type/values', {query:{limit:500,offset}});
      if (!isObject(body) || !Array.isArray(body.data) || !Number.isSafeInteger(body.total) ||
          !body.data.every(v => isObject(v) && typeof v.value === 'string'))
        throw down('Ürün tipi listesi geçersiz.');
      values.push(...body.data.map(v => ({value:v.value,count:v.count})));
      offset += body.data.length;
      if (!body.data.length || offset >= body.total) break;
    } while (offset < 10_000);
    return values;
  }
  return { byCodes, search, getProfile, health, listProductTypes };
}
