// Ana dizindeki data/ klasöründeki CSV'leri okur. Ürün ve kullanıcılar bellekte, event'ler bellek içi SQLite'ta tutulur.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** Virgüllü CSV'yi satır satır verir; tırnaklı alanları ve "" kaçışını tanır. */
export function* parseRows(text) {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0, row = [];
  while (i < text.length) {
    let cell;
    if (text[i] === '"') {
      let end = i + 1;
      while ((end = text.indexOf('"', end)) !== -1 && text[end + 1] === '"') end += 2;
      if (end === -1) throw new Error("CSV'de kapanmayan tırnak var.");
      cell = text.slice(i + 1, end).replaceAll('""', '"');
      i = end + 1;
    } else {
      let end = i;
      while (end < text.length && text[end] !== "," && text[end] !== "\n") end++;
      cell = text.slice(i, end);
      if (text[end] !== "," && cell.endsWith("\r")) cell = cell.slice(0, -1);
      i = end;
    }
    if (text[i] === "\r") i++;
    row.push(cell);
    if (text[i] === ",") { i++; if (i === text.length) row.push(""); else continue; }
    yield row;
    row = [];
    i++;
  }
}
export function* csvRecords(text) {
  let head;
  for (const r of parseRows(text)) if (head) yield Object.fromEntries(head.map((k, i) => [k, r[i] ?? ""])); else head = r;
}
export const parseCsv = (text) => [...csvRecords(text)];

// Filtrelenebilen alanlar ve tipleri: text, number, bool, date, list.
export const PRODUCT_FIELDS = {
  groupcode: "text", item_id: "list", name: "text", description: "text", brand: "text", gender: "text", category: "list", product_type: "text",
  color: "text", season: "text", price: "number", original_price: "number", discount_rate: "number",
  size: "list", size_in_stock: "list", in_stock: "bool", stock_count: "number",
};
export const USER_FIELDS = {
  user_id: "text", name: "text", surname: "text", email: "text", gender: "text", birthday: "date", age: "number", city: "text", country: "text", language: "text",
  created_at: "date", email_optin: "bool", sms_optin: "bool", whatsapp_optin: "bool", gdpr_optin: "bool", device_type: "text", last_visit_date: "date",
  last_visited_product_id: "text", last_visited_product_name: "text", last_visited_category: "text", search_query: "text",
  cart_abandoned: "bool", cart_items: "list", last_abandoned_cart_amount: "number", last_purchase_date: "date", last_purchase_amount: "number", last_purchased_product_name: "text",
};
// product_type, brand, color ve gender event'in ürününden, katalogdan okunur.
export const EVENT_FIELDS = {
  event_id: "text", event_name: "text", timestamp: "date", session_id: "text", product_id: "text", item_id: "text", name: "text", taxonomy: "text",
  unit_price: "number", unit_sale_price: "number", quantity: "number", size: "text", event_group_id: "text", search_query: "text", source: "text", device_type: "text",
  is_gift: "bool", return_reason: "text", product_type: "text", brand: "text", color: "text", gender: "text",
};

const convert = (v, type) => (v === "" || v == null ? null : type === "number" ? Number(v) : type === "bool" ? v === "1" : type === "list" ? JSON.parse(v) : v);

/** dir: data/ klasörünün URL'si (sonunda / ile). */
export function loadData(dir) {
  const text = (f) => readFileSync(new URL(f, dir), "utf8");
  const products = new Map();
  for (const r of csvRecords(text("catalog/catalog.csv"))) {
    let p = products.get(r.groupcode);
    if (!p) products.set(r.groupcode, p = {
      groupcode: r.groupcode, name: r.name, brand: r.brand, gender: r.gender, product_type: r.product_type,
      category: JSON.parse(r.category), color: r.color, description: r.description,
      price: Number(r.price), original_price: Number(r.original_price), currency: r.currency,
      discount_rate: Number(r["product_attributes.discount_rate"]), season: r["product_attributes.season"],
      image: r["product_attributes.image"], url: r.url, in_stock: false, stock_count: 0, sizes: [],
    });
    const s = { item_id: r.item_id, size: r.size, in_stock: r.in_stock === "1", stock_count: Number(r.stock_count) };
    p.sizes.push(s);
    p.in_stock ||= s.in_stock;
    p.stock_count += s.stock_count;
  }
  const users = parseCsv(text("users/users.csv")).map((u) => Object.fromEntries(Object.entries(u).map(([k, v]) => [k, convert(v, USER_FIELDS[k])])));
  const db = new DatabaseSync(":memory:");
  const rows = parseRows(text("users/events.csv")), head = rows.next().value;
  db.exec(`CREATE TABLE events (${head.map((h) => `${h} ${EVENT_FIELDS[h] === "number" ? "REAL" : "TEXT"}`).join(", ")}, ts INTEGER); BEGIN`);
  const insert = db.prepare(`INSERT INTO events VALUES (${head.map(() => "?").join(", ")}, ?)`), time = head.indexOf("timestamp");
  let eventCount = 0;
  for (const r of rows) { eventCount++; insert.run(...r.map((v) => (v === "" ? null : v)), Date.parse(r[time])); }
  db.exec("COMMIT; CREATE INDEX by_user ON events (user_id, ts); CREATE INDEX by_name ON events (event_name, ts)");
  return { products: [...products.values()], users, db, eventCount };
}
