// Filtre dili: [alan][operatör][değer]. Koşullar * ile birleşir (VE), bir koşulda birden çok değer || ile ayrılır (VEYA).
export const norm = (s) => String(s).toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export class BadRequest extends Error {}
const need = (ok, message) => { if (!ok) throw new BadRequest(message); };

const ALIAS = { is: "=", nis: "!=", gt: ">", gte: ">=", lt: "<", lte: "<=", ctn: "~", nctn: "!~", btw: "><", xst: "?" };
const COMPARE = { ">": (a, b) => a > b, ">=": (a, b) => a >= b, "<": (a, b) => a < b, "<=": (a, b) => a <= b };
const OPS = { text: ["=", "!=", "~", "!~", "?"], list: ["=", "!=", "~", "!~", "?"], bool: ["=", "!=", "?"], number: ["=", "!=", ">", ">=", "<", "<=", "><", "?"], date: ["=", "!=", ">", ">=", "<", "<=", "?"] };
const DAY = 864e5, DATE = /^\d{4}-\d{2}-\d{2}$/, ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** ISO tarih; saat dilimi yoksa Türkiye saati. Yalnızca gün verilirse o günün başı. */
export function parseTime(v, name) {
  const t = DATE.test(v) ? Date.parse(`${v}T00:00:00+03:00`) : Date.parse(/(Z|[+-]\d{2}:\d{2})$/.test(v) ? v : `${v}+03:00`);
  need(ISO.test(v) && !Number.isNaN(t), `${name} ISO 8601 tarih olmalı, örneğin 2026-12-01.`);
  return t;
}
function number(v, field) {
  need(/^-?\d+(\.\d+)?$/.test(v), `${field} için sayı bekleniyor, örneğin [${field}][>][500].`);
  return Number(v);
}

function condition(field, op, raw, type) {
  need(OPS[type].includes(op), `${field} alanında "${op}" kullanılamaz. Kullanılabilenler: ${OPS[type].join(" ")}`);
  const value = raw.trim();
  need(value !== "", `${field} için değer boş.`);
  if (op === "?") {
    need(value === "0" || value === "1", `[${field}][?] yalnızca 1 (dolu) ya da 0 (boş) alır.`);
    return (v) => (v != null && !(Array.isArray(v) && !v.length)) === (value === "1");
  }
  if (op === "><") {
    const [lo, hi, extra] = value.split(":");
    need(hi !== undefined && extra === undefined, `Aralık alt:üst biçiminde olmalı, örneğin [${field}][><][500:1000].`);
    const a = number(lo, field), b = number(hi, field);
    return (v) => v != null && v >= a && v <= b;
  }
  const values = value.split("||").map((s) => s.trim()).filter(Boolean);
  if (COMPARE[op]) {
    need(values.length === 1, `"${op}" tek değer alır.`);
    if (type === "number") { const n = number(values[0], field); return (v) => v != null && COMPARE[op](v, n); }
    // Gün verildiyse: "<= 1 Aralık" günün tamamını kapsar, "> 1 Aralık" ertesi günden başlar.
    const t = parseTime(values[0], field), edge = DATE.test(values[0]) && (op === "<=" || op === ">") ? t + DAY - 1 : t;
    return (v) => v != null && COMPARE[op](time(v), edge);
  }
  let hit;
  if (type === "number") { const set = new Set(values.map((v) => number(v, field))); hit = (v) => set.has(v); }
  else if (type === "bool") {
    const set = new Set(values.map((v) => { const b = { 1: true, true: true, 0: false, false: false }[v.toLowerCase()]; need(b !== undefined, `${field} 1/0 ya da true/false olmalı.`); return b; }));
    hit = (v) => set.has(v);
  } else if (type === "date") {
    const spans = values.map((v) => { const t = parseTime(v, field); return [t, DATE.test(v) ? t + DAY - 1 : t]; });
    hit = (v) => v != null && spans.some(([a, b]) => time(v) >= a && time(v) <= b);
  } else {
    const wanted = values.map(norm), set = new Set(wanted);
    const one = op.endsWith("~") ? (v) => { const n = norm(v); return wanted.some((w) => n.includes(w)); } : (v) => set.has(norm(v));
    hit = (v) => v != null && (Array.isArray(v) ? v.some(one) : one(v));
  }
  return op.startsWith("!") ? (v) => !hit(v) : hit;
}
const time = (v) => Date.parse(v.length === 10 ? `${v}T00:00:00+03:00` : v);

/** read(kayıt, alan) değeri verir. İstenirse doğrulanmış alan adlarını usedFields kümesine ekler. */
export function parseFilters(filters, fields, read = (x, f) => x[f], usedFields) {
  const tests = [];
  for (const text of filters) {
    if (!text.trim()) continue;
    const parts = [...text.trim().matchAll(/\[([^[\]]*)\]\[([^[\]]*)\]\[([^[\]]*)\](\*|$)/g)];
    need(parts.length && parts.map((m) => m[0]).join("") === text.trim() && !text.trim().endsWith("*"), "Filtre biçimi: [alan][operatör][değer]. Koşulları * ile birleştirin, örneğin [color][=][Siyah]*[price][<][1000].");
    for (const [, field, op, value] of parts) {
      need(Object.hasOwn(fields, field), `Bilinmeyen alan: ${field}. Kullanılabilenler: ${Object.keys(fields).join(", ")}`);
      const test = condition(field, ALIAS[op] ?? op, value, fields[field]);
      usedFields?.add(field);
      tests.push((x) => test(read(x, field)));
    }
  }
  return (x) => tests.every((t) => t(x));
}
