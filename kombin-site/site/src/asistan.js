// Asistan ile site arasındaki bağ: sistem kurallarından site bilgisi toplar, cevaptaki işlem önerilerini ayıklar.
// Yeni işlem eklemek: ACTIONS'a bir satır, store.js'teki "shop-action" dinleyicisine karşılığı, Langflow talimatına açıklaması.

/** Sistem kurallarından site bilgisi. Ad ve e-posta gönderilmez, yalnızca kullanıcı kimliği. */
export function collectContext(Insider, coupon) {
  const call = (name, fallback) => Insider?.systemRules?.call(name, fallback) ?? fallback;
  const sizes = Insider?.insiderObject?.basket?.line_items ?? [];
  const page = call("isOnProductPage") ? "ürün" : call("isOnCartPage") ? "sepet" : call("isOnAfterPaymentPage") ? "sipariş onayı"
    : call("isOnCategoryPage") ? "kategori" : call("isOnMainPage") ? "ana sayfa" : "diğer";
  return {
    user_id: Insider?.insiderObject?.user?.uuid || undefined,
    page,
    product: page === "ürün" ? call("getCurrentProduct", {}).id : undefined,
    categories: page === "kategori" ? call("getCategories", []) : undefined,
    // Onay sayfasında getPaidProducts siparişi döner; o artık sepet değil.
    cart: page === "sipariş onayı" ? [] : call("getPaidProducts", []).map((p, i) => ({ code: p.id, qty: p.quantity, size: sizes[i]?.size })),
    total: page === "sipariş onayı" ? 0 : call("getTotalCartAmount", 0),
    coupon: coupon || undefined,
  };
}

/**
 * Modele giden tek satır. Yalnızca katalogda bulunan değerler yazılır, room karakterini aşarsa sepetin sonu kısalır.
 * Langflow'daki Giriş Kuralları 500 karakterden uzun ve bağlantı içeren mesajları durdurur.
 */
export function contextLine(ctx, byCode, room) {
  if (!ctx || typeof ctx !== "object") return "";
  const pages = ["ürün", "sepet", "sipariş onayı", "kategori", "ana sayfa"];
  const parts = [];
  if (/^[\w-]{1,40}$/.test(ctx.user_id ?? "")) parts.push(`müşteri: ${ctx.user_id}`);
  if (pages.includes(ctx.page)) parts.push(`sayfa: ${ctx.page}`);
  if (byCode.has(ctx.product)) parts.push(`baktığı ürün: ${ctx.product}`);
  const known = new Set([...byCode.values()].map((p) => p.type).concat("Kadın", "Erkek", "Çocuk", "Ayakkabı & Aksesuar", "İndirim"));
  const cats = (Array.isArray(ctx.categories) ? ctx.categories : []).filter((c) => known.has(c));
  if (cats.length) parts.push(`kategori: ${cats.join(" / ")}`);
  const lines = (Array.isArray(ctx.cart) ? ctx.cart : []).flatMap((l) => {
    const p = byCode.get(l?.code);
    if (!p || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 99) return [];
    return [`${p.code}${p.sizes.includes(l.size) ? ` beden ${l.size},` : ""} ${l.qty} adet`];
  });
  const total = Number.isFinite(ctx.total) && ctx.total > 0 && ctx.total < 1e6 ? `; sepet tutarı: ${ctx.total.toFixed(2).replace(".", ",")} TL` : "";
  const coupon = /^[A-Z0-9]{3,20}$/.test(ctx.coupon ?? "") ? `; uygulanan kupon: ${ctx.coupon}` : "";
  for (let n = lines.length; n >= 0; n--) {
    const cart = lines.length ? `sepet: ${lines.slice(0, n).join("; ")}${n < lines.length ? `${n ? "; " : ""}ve ${lines.length - n} ürün daha` : ""}${total}${coupon}` : "sepet: boş";
    const text = `\n[Site bilgisi: ${[...parts, cart].join("; ")}]`;
    if (text.length <= room) return text;
  }
  return "";
}

const PAGES = {
  sepet: "Sepete git", odeme: "Ödemeye geç", favoriler: "Favorilerime git", hesabim: "Siparişlerimi göster", "siparis-takip": "Sipariş takibini aç",
  "bilgi/teslimat": "Teslimat koşulları", "bilgi/iade": "İade koşulları",
};
// Aynı adlı ürünler fiyatından ayrılsın diye sahiplik düğmesinde fiyat da yazar.
function sorAdi(metin, byCode) {
  const p = byCode.get(/^(MP\d+) bende$/.exec(metin)?.[1]);
  return p ? `Bu bende: ${p.name}, ${p.price.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL` : metin.replace(/MP\d+/g, (c) => byCode.get(c)?.name ?? c);
}
const ACTIONS = {
  sepet: ([code, size], byCode) => {
    const p = byCode.get(code);
    if (!p) return null;
    const pick = size || (p.sizes.length === 1 ? p.sizes[0] : "");
    if (!pick) return { type: "sayfa", page: `urun/${code}`, label: `${p.name}: beden seç` };
    return p.sizes.includes(pick) && !p.soldOut.includes(pick) ? { type: "sepet", code, size: pick, label: `Sepete ekle: ${p.name}${p.sizes.length > 1 ? ` (${pick})` : ""}` } : null;
  },
  kupon: ([code]) => (/^[A-Z0-9]{3,20}$/.test(code ?? "") ? { type: "kupon", code, label: `${code} kuponunu uygula` } : null),
  // Hazır cevap düğmesi: müşteri basınca metin bota mesaj olarak gider. Ürün kodu düğmede adıyla görünür.
  sor: ([metin], byCode) => (/^[\p{L}\p{N} ,?]{2,80}$/u.test(metin ?? "") ? { type: "sor", metin, label: sorAdi(metin, byCode) } : null),
  sayfa: ([page]) => (Object.hasOwn(PAGES, page ?? "") ? { type: "sayfa", page, label: PAGES[page] } : null),
};

/** "[[sepet:MP57061:S]]" gibi işaretleri metinden çıkarır; yalnızca geçerli işlemler döner. Müşteri düğmeye basmadan hiçbiri çalışmaz. */
export function parseReply(answer, byCode) {
  const actions = [], seen = new Set();
  const text = answer.replace(/\[\[([a-z]+):([^\[\]\n]*)\]\]/g, (_, type, rest) => {
    const action = Object.hasOwn(ACTIONS, type) ? ACTIONS[type](rest.split(":").map((s) => s.trim()), byCode) : null;
    const anahtar = action?.metin ?? action?.label;
    if (action && !seen.has(anahtar) && actions.filter((a) => (a.type === "sor") === (type === "sor")).length < 4) { seen.add(anahtar); actions.push(action); }
    return "";
  }).replace(/\[\[[^\]\n]*\]?$/, "").replace(/\[$/, ""); // akış sırasında yarım kalan işaret
  return { text: text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), actions };
}

const DURUMLAR = new Set(["hello", "clarify", "ok", "no_match", "error"]);

/** bot/server.mjs cevabının sonundaki [[stil:v2:{...}]] işareti; yoksa ya da bozuksa null. */
export function parseStil(answer) {
  const json = /\[\[stil:v2:(\{[^\[\]\n]*\})\]\]/.exec(answer)?.[1];
  if (!json) return null;
  try {
    const stil = JSON.parse(json);
    return DURUMLAR.has(stil.status) ? stil : null;
  } catch { return null; }
}

/** Cevaba göre Modi'nin sırayla yapacağı hareketler ve süreleri (ms). */
export function ruhSec(stil, actions = []) {
  const oneri = ["al", 2200, "yerine", 6000];
  if (!stil) return actions.some((a) => a.type === "sepet") ? oneri : ["bekle"];
  if (stil.status === "ok") return stil.changed ? ["yerine", 6000] : oneri;
  return { hello: ["selam", 2500], clarify: ["bekle"] }[stil.status] ?? ["alma", 3000];
}
