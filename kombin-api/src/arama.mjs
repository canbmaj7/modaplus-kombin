// Ürün araması: kelime başı ve çekim eki eşleşmesi; sonuç yoksa küçük yazım hatalarına izin verir.
export const norm = (s) => s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const CAT_WORDS = { kadin: "kadın", erkek: "erkek", cocuk: "çocuk", aksesuar: "aksesuar" };
const GENDER_WORDS = { ...CAT_WORDS, unisex: "unisex" };
const SYNONYMS = {
  Saat: "kol saati", Jean: "kot pantolon denim", Tişört: "tshirt", Sweatshirt: "svetşört", "Mont & Palto": "mont palto kaban kışlık",
  "Güneş Gözlüğü": "gözlük", "Eşofman Altı": "jogger", "Şal & Fular": "atkı eşarp", Bot: "ayakkabı bot", "Sandalet & Terlik": "sandalet terlik",
  Küpe: "takı", Kolye: "takı", Yüzük: "takı", Bileklik: "takı bilezik", "Takı Seti": "takı",
};
const words = (s) => norm(s).replace(/t-shirt/g, "tshirt").split(/[^a-z0-9]+/).filter(Boolean);

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
// "saati" -> "saat", "elbiseler" -> "elbise": sorgu ürün kelimesinden en çok 3 harf uzun olabilir.
const exact = (w, t) => t.startsWith(w) || (t.length >= 3 && w.startsWith(t) && w.length - t.length <= 3) || (/^\d{3,}$/.test(w) && t.includes(w));
const fuzzy = (w, t) => exact(w, t) || (w.length >= 4 && Math.abs(w.length - t.length) <= 2 && distance(w, t) <= (w.length >= 8 ? 2 : 1));

const cache = new WeakMap(); // ürün listesi -> kelime dizini

/** { list, approximate } */
export function searchProducts(products, query) {
  const q = words(query);
  if (!q.length) return { list: [], approximate: false };
  let index = cache.get(products);
  if (!index) cache.set(products, index = products.map((p) => [p, words(`${p.name} ${p.type} ${p.color} ${CAT_WORDS[p.category] ?? ""} ${GENDER_WORDS[p.gender] ?? ""} ${p.code} ${SYNONYMS[p.type] ?? ""}`)]));
  // Aynı kelime binlerce üründe geçtiği için karşılaştırma sonucu kelime başına bir kez hesaplanır.
  const run = (match) => {
    const seen = q.map(() => new Map());
    const hit = (i, t) => { let v = seen[i].get(t); if (v === undefined) seen[i].set(t, v = match(q[i], t)); return v; };
    return index.filter(([, tokens]) => q.every((_, i) => tokens.some((t) => hit(i, t)))).map(([p]) => p);
  };
  const list = run(exact);
  if (list.length) return { list, approximate: false };
  const near = run(fuzzy);
  return { list: near, approximate: near.length > 0 };
}
