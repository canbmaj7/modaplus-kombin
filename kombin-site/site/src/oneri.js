// Modi'nin önerileri: gezinme geçmişi ve ürün benzerliği. Geçmiş yalnızca bu tarayıcıda durur, sunucuya gitmez.
const GRUP = [
  ["Gömlek", "Bluz", "Tunik", "Tişört", "Kazak", "Sweatshirt"], ["Pantolon", "Jean", "Etek", "Şort", "Kapri", "Tayt", "Eşofman Altı"],
  ["Ceket", "Mont & Palto", "Yelek", "Yağmurluk"], ["Elbise", "Tulum", "Takım Elbise"], ["Ayakkabı", "Bot", "Sandalet & Terlik"], ["Çanta", "Sırt Çantası", "Cüzdan"],
  ["Kolye", "Küpe", "Bileklik", "Yüzük", "Takı Seti"],
].reduce((m, tipler, i) => (tipler.forEach((t) => m.set(t, i)), m), new Map());
const AILE = [["Siyah", "Antrasit", "Gri", "Gri Melanj", "Çelik"], ["Beyaz", "Kırık Beyaz", "Krem", "Bej", "Ten Rengi"], ["Kahverengi", "Taba", "Bakır", "Bronz", "Vizon", "Kiremit"],
  ["Lacivert", "Mavi", "Petrol", "Turkuaz"], ["Kırmızı", "Bordo", "Mercan"], ["Pembe", "Fuşya", "Gül Kurusu", "Şeftali"], ["Mor", "Lila", "Leylak"], ["Yeşil", "Haki", "Mint", "Deniz Yeşili", "Fıstık Yeşili"],
  ["Altın", "Sarı", "Hardal"], ["Gümüş", "Metalik"]].reduce((m, renkler, i) => (renkler.forEach((r) => m.set(r, i)), m), new Map());

const stokta = (p) => p.sizes.some((s) => !p.soldOut.includes(s));
const sozler = new WeakMap();
/** Adın tarzı anlatan kelimeleri: marka, renk ve tür çıkınca "kruvaze", "kuşaklı", "topuklu" kalır. */
function tarz(p) {
  let s = sozler.get(p);
  if (!s) {
    const at = new Set(`${p.brand} ${p.color} ${p.type} erkek kadın çocuk`.toLocaleLowerCase("tr-TR").split(/[^\p{L}\p{N}]+/u));
    sozler.set(p, (s = new Set(p.name.toLocaleLowerCase("tr-TR").split(/[^\p{L}\p{N}]+/u).filter((k) => k.length > 2 && !at.has(k)))));
  }
  return s;
}

/** İki ürün ne kadar benziyor: tür, renk, tarz, fiyat ve marka. Cinsiyeti ya da ürün ailesi farklıysa 0. */
export function benzerlik(a, b) {
  if (a.gender !== b.gender && a.gender !== "unisex" && b.gender !== "unisex") return 0;
  let n = a.type === b.type ? 5 : GRUP.has(a.type) && GRUP.get(a.type) === GRUP.get(b.type) ? 2 : 0;
  if (!n) return 0;
  if (a.gender === b.gender) n += 1;
  n += a.color === b.color ? 2.5 : AILE.has(a.color) && AILE.get(a.color) === AILE.get(b.color) ? 1.5 : 0;
  let ortak = 0;
  for (const k of tarz(a)) if (tarz(b).has(k)) ortak++;
  n += Math.min(ortak, 3) * 1.5;
  n += Math.max(0, 2.5 - 2 * Math.abs(Math.log(a.price / b.price)));
  return n + (a.brand === b.brand ? 0.5 : 0);
}

// Müşteriye söylenebilecek tarz kelimeleri; "uzun", "parmak" gibi tek başına anlamsız olanlar yazılmaz.
const SOYLENIR = new Set(["kruvaze", "kuşaklı", "kapitone", "blazer", "oversize", "biker", "saten", "şifon", "payetli", "abiye", "topuklu", "deri", "ekose", "çizgili", "çiçekli", "puantiyeli", "clutch", "tote", "klasik", "babet", "loafer", "kapüşonlu"]);

const KAYIT = 40, GUN = 864e5;
/** Yeni gezinme kaydını başa ekler. kayit: { c: ürün kodu } ya da { k: kategori, tip }. */
export function gecmiseEkle(gecmis, kayit, now = Date.now()) {
  const ayni = (g) => (kayit.c ? g.c === kayit.c : g.k === kayit.k && g.tip === kayit.tip);
  const eski = gecmis.find(ayni);
  return [{ ...kayit, t: now, n: (eski?.n ?? 0) + 1 }, ...gecmis.filter((g) => !ayni(g))].slice(0, KAYIT);
}

/** Müşterinin ilgisini en güçlüden zayıfa sıralar: sepet ve favori daha ağır, eski bakışlar daha hafif. */
function ilgiler({ gecmis, favs = [], cart = [] }, byCode, now) {
  const m = new Map();
  const ekle = (p, w, nereden) => { const x = m.get(p.code); if (x) { x.w += w; if (nereden !== "bakti") x.nereden = nereden; } else m.set(p.code, { p, w, nereden }); };
  gecmis.forEach((g, i) => {
    const w = (1 + Math.min(g.n - 1, 3) * 0.4) * 0.5 ** ((now - g.t) / (7 * GUN)) * 0.93 ** i;
    if (byCode.has(g.c)) ekle(byCode.get(g.c), w, "bakti");
    else if (g.tip) m.set(`${g.k}|${g.tip}`, { k: g.k, tip: g.tip, w: w * 0.8, nereden: "tur" });
  });
  for (const c of favs) if (byCode.has(c)) ekle(byCode.get(c), 1.3, "favori");
  for (const { code } of cart) if (byCode.has(code)) ekle(byCode.get(code), 1.1, "sepet");
  return [...m.values()].sort((a, b) => b.w - a.w).slice(0, 8);
}

const YER = { bakti: "Baktığın", favori: "Favorindeki", sepet: "Sepetindeki" };
const puanla = (list, f) => list.map((p) => [p, f(p)]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
const model = (p) => `${p.type}|${[...tarz(p)].join(" ")}`;

/** Ana sayfa: her ilgi sırayla bir ürün önerir; böylece tek bir bakış bütün rafı kaplamaz. Geçmiş yoksa boş döner. */
export function gecmiseGore(products, byCode, sinyal, { adet = 8, haric = [], now = Date.now() } = {}) {
  const ilgi = ilgiler(sinyal, byCode, now);
  const alinmaz = new Set([...haric, ...ilgi.map((i) => i.p?.code), ...sinyal.gecmis.map((g) => g.c)]);
  const adaylar = products.filter((p) => !alinmaz.has(p.code) && stokta(p));
  const ayni = (i, p) => p.type === i.tip && (i.k === "indirim" ? !!p.oldPrice : p.category === i.k);
  // Bir ilginin adayları, müşterinin öteki ilgilerine de yakınsa öne geçer.
  const listeler = ilgi.map((i) => ({
    i, sira: puanla(adaylar, (p) => (i.p ? benzerlik(i.p, p) : ayni(i, p) ? 5 : 0)).slice(0, 60)
      .map(([p, n]) => [p, n + ilgi.reduce((t, j) => t + (j !== i && j.p ? benzerlik(j.p, p) * j.w * 0.08 : 0), 0)]).sort((a, b) => b[1] - a[1]),
  }));
  const sonuc = [], modeller = new Map();
  for (let tur = 0; tur < adet && sonuc.length < adet; tur++) {
    for (const { i, sira } of listeler) {
      if (sonuc.length === adet) break;
      const bul = sira.find(([p]) => !sonuc.some((s) => s.p === p) && (modeller.get(model(p)) ?? 0) < 2);
      if (!bul) continue;
      modeller.set(model(bul[0]), (modeller.get(model(bul[0])) ?? 0) + 1);
      sonuc.push({ p: bul[0], neden: i.p ? `${YER[i.nereden]} ${i.p.name} ile aynı tarzda` : `${i.tip} gezdiğin için` });
    }
  }
  return sonuc;
}

/** Ürün sayfası: bu ürüne en çok benzeyenler. Müşterinin gezdiklerine yakın olanlar eşitlikte öne geçer. */
export function benzerler(p, products, byCode, sinyal, { adet = 4, para = String, now = Date.now() } = {}) {
  const ilgi = ilgiler(sinyal, byCode, now).filter((i) => i.p && i.p !== p);
  const sira = puanla(products.filter((x) => x !== p && stokta(x)), (x) => benzerlik(p, x)).slice(0, 80)
    .map(([x, n]) => [x, n + ilgi.reduce((t, i) => t + benzerlik(i.p, x) * i.w * 0.05, 0)]).sort((a, b) => b[1] - a[1]);
  const sonuc = [], modeller = new Map();
  for (const [x] of sira) {
    if (sonuc.length === adet) break;
    const m = modeller.get(model(x)) ?? 0;
    if (m >= 2) continue;
    modeller.set(model(x), m + 1);
    const ortak = [...tarz(p)].find((k) => SOYLENIR.has(k) && tarz(x).has(k)), fark = Math.round(p.price - x.price);
    const neden = [x.color === p.color && "Aynı renk", ortak && `${ortak[0].toLocaleUpperCase("tr-TR")}${ortak.slice(1)} model`, fark >= p.price * 0.1 && `${para(fark)} daha ucuz`].filter(Boolean).slice(0, 2);
    sonuc.push({ p: x, neden: neden.map((n, i) => (i ? n[0].toLocaleLowerCase("tr-TR") + n.slice(1) : n)).join(", ") || "Fiyatı ve tarzı yakın" });
  }
  return sonuc;
}
