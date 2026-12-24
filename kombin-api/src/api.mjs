// /api/v1: katalog ve kullanıcı verisi. Salt okunur. Uçların açıklaması: docs/api.md
import { BadRequest, parseFilters, parseTime } from "./filtre.mjs";
import { searchProducts } from "./arama.mjs";
import { EVENT_FIELDS, PRODUCT_FIELDS, USER_FIELDS } from "./veri.mjs";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, x-api-key" };
const need = (ok, message) => { if (!ok) throw new BadRequest(message); };
const list = (v) => v.split(",").map((s) => s.trim()).filter(Boolean);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** "takim1:anahtar1,takim2:anahtar2" -> Map(anahtar -> takım) */
export const parseKeys = (text) => new Map(list(text).map((s) => { const i = s.indexOf(":"); if (i < 1 || i === s.length - 1) throw new Error("TEAM_KEYS biçimi: takim1:anahtar1,takim2:anahtar2"); return [s.slice(i + 1), s.slice(0, i)]; }));

function known(q, names) {
  for (const k of q.keys()) need(names.includes(k), `Bilinmeyen parametre: ${k}. Kullanılabilenler: ${names.join(", ")}`);
}
function int(q, name, fallback, min, max) {
  const v = q.get(name);
  if (v === null || v === "") return fallback;
  need(/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max, `${name} ${min} ile ${max} arasında tam sayı olmalı.`);
  return Number(v);
}
function pick(q, names) {
  const f = list(q.get("fields") ?? "");
  for (const k of f) need(names.includes(k), `Bilinmeyen alan: ${k}. Kullanılabilenler: ${names.join(", ")}`);
  return f.length ? (x) => Object.fromEntries(f.map((k) => [k, x[k] ?? null])) : (x) => x;
}
function page(q, all, map = (x) => x) {
  const limit = int(q, "limit", 50, 1, 500), offset = int(q, "offset", 0, 0, 1e9);
  return { data: all.slice(offset, offset + limit).map(map), total: all.length, limit, offset };
}
function sorted(q, all, fields) {
  const s = q.get("sort");
  if (!s) return all;
  const [field, dir = "asc", extra] = s.split(":");
  need(Object.hasOwn(fields, field) && fields[field] !== "list" && extra === undefined && ["asc", "desc"].includes(dir), "sort biçimi: alan:asc ya da alan:desc, örneğin price:asc.");
  const sign = dir === "asc" ? 1 : -1, key = fields[field] === "date" ? (v) => Date.parse(v) : (v) => v;
  // Boş değerler her iki yönde de sonda kalır.
  return [...all].sort((a, b) => {
    const x = a[field], y = b[field];
    if (x == null || y == null) return (x == null) - (y == null);
    return sign * (fields[field] === "text" ? x.localeCompare(y, "tr") : key(x) - key(y));
  });
}
function values(all, field, read) {
  const n = new Map();
  for (const x of all) for (const v of [read(x, field)].flat()) if (v != null) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value), "tr"));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) { need((size += c.length) <= 100_000, "İstek çok büyük."); chunks.push(c); }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new BadRequest("Geçersiz JSON."); }
  need(isObject(body), "JSON nesnesi bekleniyor.");
  return body;
}

export function createApi({ products, users, db, keys = new Map(), log = null }) {
  const byCode = new Map(products.map((p) => [p.groupcode, p])), byUser = new Map(users.map((u) => [u.user_id, u])), byEmail = new Map(users.map((u) => [u.email, u]));
  const searchable = products.map((p) => ({ p, code: p.groupcode, name: p.name, type: p.product_type, color: p.color, gender: p.gender }));
  const readProduct = (p, f) => (f === "size" ? p.sizes.map((s) => s.size) : f === "size_in_stock" ? p.sizes.filter((s) => s.in_stock).map((s) => s.size) : f === "item_id" ? p.sizes.map((s) => s.item_id) : p[f]);
  const readUser = (u, f) => u[f];
  const CATALOG = new Set(["product_type", "brand", "color", "gender"]);
  const readEvent = (e, f) => (CATALOG.has(f) ? byCode.get(e.product_id)?.[f] : f === "is_gift" ? e.is_gift === "1" : e[f]);
  const productKeys = Object.keys(products[0]);

  /** Boş alanlar yazılmaz; ürünlü event'lere görsel, sayfa ve para birimi eklenir. */
  const showEvent = (e) => {
    const out = {};
    for (const [k, v] of Object.entries(e)) if (v !== null && k !== "ts") out[k] = k === "is_gift" ? true : v;
    const p = byCode.get(e.product_id);
    return p ? { ...out, currency: p.currency, url: p.url, product_image_url: p.image } : out;
  };
  const eventNames = new Set(db.prepare("SELECT DISTINCT event_name n FROM events").all().map((r) => r.n));
  const checkNames = (names) => { for (const n of names) need(eventNames.has(n), `Bilinmeyen event: ${n}. Kullanılabilenler: ${[...eventNames].sort().join(", ")}`); return names; };
  const range = (since, until) => [since ? parseTime(since, "since") : 0, until ? parseTime(until, "until") + (until.length === 10 ? 864e5 - 1 : 0) : 9e15];
  const userEvents = (id, names, [a, b]) => db.prepare(`SELECT * FROM events WHERE user_id = ? AND ts BETWEEN ? AND ? ${names.length ? `AND event_name IN (${names.map(() => "?").join(", ")})` : ""} ORDER BY ts DESC, rowid DESC`).all(id, a, b, ...names);

  function eventCounts(names, filters, [a, b]) {
    const fields = new Set();
    const test = parseFilters(filters, EVENT_FIELDS, readEvent, fields);
    const where = `event_name IN (${names.map(() => "?").join(", ")}) AND ts BETWEEN ? AND ?`;
    const counts = new Map();
    if (!fields.size) {
      const rows = db.prepare(`SELECT user_id, COUNT(*) AS n FROM events WHERE ${where} GROUP BY user_id`);
      for (const row of rows.iterate(...names, a, b)) counts.set(row.user_id, row.n);
      return counts;
    }

    // Sütunlar yalnızca EVENT_FIELDS ile doğrulanan adlardan gelir. Katalog alanları olayda değil üründedir.
    const columns = new Set([...fields].map(f => CATALOG.has(f) ? "product_id" : f));
    const byProduct = columns.size === 1 && columns.has("product_id") ? new Map() : null;
    columns.add("user_id");
    const rows = db.prepare(`SELECT ${[...columns].join(", ")} FROM events WHERE ${where}`);
    for (const e of rows.iterate(...names, a, b)) {
      // Aynı ürünün farklı olayları yalnızca ürün tabanlı filtrelerde aynı sonucu verir.
      let matches = byProduct?.get(e.product_id);
      if (matches === undefined) {
        matches = test(e);
        byProduct?.set(e.product_id, matches);
      }
      if (matches) counts.set(e.user_id, (counts.get(e.user_id) ?? 0) + 1);
    }
    return counts;
  }

  const routes = {
    "GET /catalog/products": (q) => {
      known(q, ["filter", "q", "sort", "fields", "limit", "offset"]);
      const base = q.get("q") ? searchProducts(searchable, q.get("q")).list.map((x) => x.p) : products;
      return page(q, sorted(q, base.filter(parseFilters(q.getAll("filter"), PRODUCT_FIELDS, readProduct)), PRODUCT_FIELDS), pick(q, productKeys));
    },
    "GET /catalog/products/:id": (q, id) => { known(q, []); return byCode.get(id); },
    "GET /catalog/attributes": (q) => { known(q, []); return { data: Object.entries(PRODUCT_FIELDS).map(([name, type]) => ({ name, type })) }; },
    "GET /catalog/attributes/:id/values": (q, id) => { known(q, ["limit", "offset"]); return Object.hasOwn(PRODUCT_FIELDS, id) ? page(q, values(products, id, readProduct)) : null; },

    "GET /users": (q) => {
      known(q, ["filter", "event", "event_filter", "since", "until", "min_count", "sort", "fields", "limit", "offset"]);
      let found = users.filter(parseFilters(q.getAll("filter"), USER_FIELDS, readUser)), counts = null;
      const names = checkNames(list(q.get("event") ?? ""));
      if (names.length) {
        const min = int(q, "min_count", 1, 1, 1e6);
        counts = eventCounts(names, q.getAll("event_filter"), range(q.get("since"), q.get("until")));
        found = found.filter((u) => (counts.get(u.user_id) ?? 0) >= min);
      } else for (const k of ["event_filter", "since", "until", "min_count"]) need(!q.has(k), `${k} için event parametresi de gerekir, örneğin event=purchase.`);
      const show = pick(q, Object.keys(USER_FIELDS));
      return page(q, sorted(q, found, USER_FIELDS), (u) => (counts ? { ...show(u), event_count: counts.get(u.user_id) } : show(u)));
    },
    "GET /users/attributes": (q) => { known(q, []); return { data: Object.entries(USER_FIELDS).map(([name, type]) => ({ name, type })) }; },
    "GET /users/attributes/:id/values": (q, id) => { known(q, ["limit", "offset"]); return Object.hasOwn(USER_FIELDS, id) ? page(q, values(users, id, readUser)) : null; },
    "GET /users/events": (q) => { known(q, []); return { data: db.prepare("SELECT event_name, COUNT(*) count, COUNT(DISTINCT user_id) user_count FROM events GROUP BY event_name ORDER BY count DESC").all() }; },
    "GET /users/:id/attributes": (q, id) => { known(q, ["fields"]); const u = byUser.get(id); return u && pick(q, Object.keys(USER_FIELDS))(u); },
    "GET /users/:id/events": (q, id) => {
      known(q, ["event_name", "filter", "since", "until", "limit", "offset"]);
      if (!byUser.has(id)) return null;
      return page(q, userEvents(id, checkNames(list(q.get("event_name") ?? "")), range(q.get("since"), q.get("until"))).filter(parseFilters(q.getAll("filter"), EVENT_FIELDS, readEvent)), showEvent);
    },
    "POST /user/profile": (q, _, body) => {
      known(q, []);
      const ids = body.identifiers;
      need(isObject(ids) && (typeof ids.uuid === "string" || typeof ids.email === "string"), 'identifiers içinde uuid ya da email gerekli, örneğin {"identifiers":{"uuid":"u_1001"}}.');
      const u = typeof ids.uuid === "string" ? byUser.get(ids.uuid) : byEmail.get(ids.email.toLowerCase());
      if (!u) return null;
      const wanted = body.attributes ?? Object.keys(USER_FIELDS);
      need(Array.isArray(wanted) && wanted.every((k) => Object.hasOwn(USER_FIELDS, k)), `attributes şu adlardan oluşan bir liste olmalı: ${Object.keys(USER_FIELDS).join(", ")}`);
      const out = { attributes: Object.fromEntries(wanted.map((k) => [k, u[k]])), events: {} }, ev = body.events ?? {};
      need(isObject(ev) && (ev.wanted === undefined || Array.isArray(ev.wanted)) && [ev.start_date, ev.end_date].every((d) => d === undefined || typeof d === "string"), "events biçimi: { start_date, end_date, wanted: [{ event_name, params }] }");
      const r = range(ev.start_date, ev.end_date);
      for (const w of ev.wanted ?? []) {
        need(isObject(w) && typeof w.event_name === "string" && (w.params === undefined || Array.isArray(w.params)), "wanted içindeki her kayıt { event_name, params } olmalı; params isteğe bağlı bir listedir.");
        const rows = userEvents(u.user_id, checkNames([w.event_name]), r).slice(0, 500).map(showEvent);
        out.events[w.event_name] = w.params ? rows.map((e) => Object.fromEntries(["timestamp", ...w.params].filter((k) => Object.hasOwn(e, k)).map((k) => [k, e[k]]))) : rows;
      }
      return out;
    },
  };
  const table = Object.entries(routes).map(([k, run]) => { const [method, path] = k.split(" "); return { method, parts: path.slice(1).split("/"), run }; });
  const find = (method, parts) => {
    // Sabit adresler (users/attributes) değişkenli olanlardan (users/:id) önce denenir.
    const hits = table.filter((r) => r.parts.length === parts.length && r.parts.every((p, i) => p === ":id" || p === parts[i])).sort((a, b) => a.parts.filter((p) => p === ":id").length - b.parts.filter((p) => p === ":id").length);
    return { route: hits.find((r) => r.method === method), exists: hits.length > 0 };
  };

  return async function handler(req, res) {
    const send = (status, body) => res.writeHead(status, { ...CORS, "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
    try {
      const url = new URL(req.url, "http://x"), path = url.pathname.replace(/\/$/, "");
      if (req.method === "OPTIONS") return res.writeHead(204, CORS).end();
      if (path === "/api/v1/health") return send(200, { ok: true, products: products.length, users: users.length });
      if (!path.startsWith("/api/v1/")) return send(404, { error: "Bulunamadı. Adresler /api/v1 ile başlar." });
      if (keys.size) {
        const team = keys.get(req.headers["x-api-key"]);
        if (!team) return send(401, { error: "Geçerli bir x-api-key başlığı gerekli." });
        log?.(JSON.stringify({ t: new Date().toISOString(), team, method: req.method, path, q: url.search.slice(0, 300) }));
      }
      const parts = path.slice(8).split("/").map(decodeURIComponent), { route, exists } = find(req.method, parts);
      if (!route) return exists ? send(405, { error: "Bu adres bu yöntemi desteklemiyor. API salt okunurdur." }) : send(404, { error: "Bulunamadı." });
      const body = await route.run(url.searchParams, parts[route.parts.indexOf(":id")], req.method === "POST" ? await readJson(req) : undefined);
      return body ? send(200, body) : send(404, { error: "Bulunamadı." });
    } catch (err) {
      if (err instanceof BadRequest || err instanceof URIError) return send(400, { error: err.message });
      console.error(err);
      return send(500, { error: "Beklenmeyen bir hata oluştu." });
    }
  };
}
