// Stilist motoru: katalogdan uygun adayları süzer, seçimi LLM'e yaptırır, sonucu taze stok ve fiyatla doğrular.
// bot/server.mjs çağırır: recommend(input, data) -> { status: "ok" | "no_match" | "clarify", anchor, items: [2 parça], extraK, totalK }
// LLM yalnızca aday numarası seçer. Cevap vermez ya da geçersiz seçerse aynı adaylardan kuralla seçilir.
import { norm } from '../intent.mjs';
import { kurus, stokluBedenler } from '../llm.mjs';
import { llmSec } from './sec.mjs';

const GRUPLAR = {
  ust: ['Gömlek', 'Bluz', 'Kazak', 'Tişört', 'Sweatshirt', 'Tunik'],
  alt: ['Pantolon', 'Jean', 'Etek', 'Şort', 'Kapri', 'Tayt', 'Eşofman Altı'],
  dis: ['Ceket', 'Mont & Palto', 'Yelek', 'Yağmurluk'],
  tek: ['Elbise', 'Tulum', 'Takım Elbise'],
  ayak: ['Ayakkabı', 'Bot', 'Sandalet & Terlik'],
  canta: ['Çanta', 'Sırt Çantası'],
  aks: ['Kemer', 'Şal & Fular', 'Kolye', 'Küpe', 'Bileklik', 'Saat', 'Şapka', 'Kravat', 'Güneş Gözlüğü', 'Yüzük', 'Takı Seti', 'Cüzdan', 'Kol Düğmesi'],
};
const YANINA = { ust: ['alt', 'ayak'], alt: ['ust', 'ayak'], dis: ['alt', 'ayak'], tek: ['ayak', 'canta'], ayak: ['ust', 'alt'], canta: ['ust', 'ayak'], aks: ['ust', 'alt'] };
// Müşterinin adıyla istediği parça -> katalog tipi
const PARCALAR = { ayakkabi: 'Ayakkabı', bot: 'Bot', elbise: 'Elbise', kolye: 'Kolye', gomlek: 'Gömlek', jean: 'Jean', etek: 'Etek', pantolon: 'Pantolon', ceket: 'Ceket', canta: 'Çanta', tisort: 'Tişört', kazak: 'Kazak', kemer: 'Kemer', kupe: 'Küpe', saat: 'Saat', bluz: 'Bluz' };
const UYGUNSUZ = {
  ofis: ['Şort', 'Eşofman Altı', 'Tayt', 'Sweatshirt', 'Kapri', 'Sandalet & Terlik', 'Sırt Çantası', 'Tişört'],
  davet: ['Şort', 'Eşofman Altı', 'Tayt', 'Sweatshirt', 'Kapri', 'Jean', 'Sırt Çantası', 'Tişört', 'Sandalet & Terlik', 'Bot'],
};
const NOTR = ['Siyah', 'Beyaz', 'Bej', 'Gri', 'Kahverengi', 'Lacivert'];
const ADAY = 16;

// Seçim ürün adına bakar, fotoğrafı görmez: abiye bir parça davet sayılır, yanına düz ayakkabı aday olmaz.
const davetMi = (ana, istek) => norm(istek.ortam) === 'davet' || /abiye/.test(norm(ana.name));
const grubu = (tip) => Object.keys(GRUPLAR).find((g) => GRUPLAR[g].includes(tip));
const kod = (p) => p.groupcode;
const fiyat = (p) => kurus(p.price);

/** Verilen beden stokta yoksa ve ürünün beden türüyle aynıysa null: 38 yokken 39 önerilmez. */
export function bedenSec(p, istenen) {
  const stok = stokluBedenler(p);
  if (!stok.length) return null;
  if (istenen) {
    const ayni = stok.find((s) => norm(s) === norm(istenen));
    if (ayni) return ayni;
    const sayi = /^\d+$/.test(istenen), ayak = grubu(p.product_type) === 'ayak';
    if (sayi ? ayak === Number(istenen) >= 35 && stok.some((s) => /^\d+$/.test(s)) : stok.some((s) => /^[xsml]+$/i.test(s))) return null;
  }
  return stok[Math.floor((stok.length - 1) / 2)];
}

function yasaklar(ana, istek) {
  const yasak = new Set(UYGUNSUZ[davetMi(ana, istek) ? 'davet' : norm(istek.ortam)] ?? []);
  if (ana.season === 'kis') for (const t of ['Şort', 'Kapri', 'Sandalet & Terlik']) yasak.add(t);
  if (ana.season === 'yaz') for (const t of ['Bot', 'Kazak']) yasak.add(t);
  return yasak;
}
export const hedefler = (ana) => (ana.gender === 'unisex' ? ['unisex', 'kadin', 'erkek'] : [ana.gender, 'unisex']);

function yuvalar(ana, istek) {
  const yasak = yasaklar(ana, istek);
  const tipler = (g) => GRUPLAR[g].filter((t) => !yasak.has(t));
  const liste = YANINA[grubu(ana.product_type)].map((g) => ({ grup: g, tipler: tipler(g) }));
  const ad = Object.keys(PARCALAR).find((k) => norm(istek.parca).split(/\s+/).some((s) => s.startsWith(k)));
  const tip = PARCALAR[ad];
  if (tip && tip !== ana.product_type) {
    const g = grubu(tip), yer = liste.findIndex((y) => y.grup === g);
    liste[yer < 0 ? 1 : yer] = { grup: g, tipler: [tip], istenen: true };
  }
  return liste;
}

// Kural puanı: LLM'e giden kısa listeyi sıralar, LLM yoksa seçimi yapar.
function puan(p, ana, input) {
  let n = 0;
  const renk = norm(p.color);
  if (NOTR.some((r) => norm(r) === renk)) n += 3;
  if (renk === norm(ana.color)) n -= 2;
  if (input.istek.renk && norm(input.istek.renk).includes(renk)) n += 8;
  if ((input.profile?.colors ?? []).some((r) => norm(r) === renk)) n += 2;
  if (p.season === ana.season) n += 2;
  if (davetMi(ana, input.istek) && /topuklu|clutch/.test(norm(p.name))) n += 5;
  if (ana.season === 'kis' && p.season === 'yaz' || ana.season === 'yaz' && p.season === 'kis') n -= 6;
  const oran = fiyat(p) / fiyat(ana);
  if (oran > 0.15 && oran < 0.8) n += 1;
  if (/baski|spor|cizgi film|terlik/.test(norm(p.name)) && norm(input.istek.ortam) !== 'spor') n -= 2;
  return n;
}

async function adaylar(yuva, ana, input, data, { maxK, exclude }) {
  if (maxK !== null && maxK < 0) return [];
  const davet = davetMi(ana, input.istek), topuklu = davet && yuva.grup === 'ayak' && ana.gender === 'kadin';
  const renkler = [...(input.istek.renk ? [input.istek.renk] : NOTR), ...(davet ? ['topuklu', 'clutch'] : [])];
  const sorgu = { types: yuva.tipler, groups: hedefler(ana), maxK, exclude };
  const sonuc = await Promise.all([null, ...renkler].map((q) => data.search({ ...sorgu, q })));
  const istemez = new Set(input.exclude.map(norm)), tekil = new Map();
  for (const p of sonuc.flat()) {
    if (!istemez.has(norm(p.color)) && fiyat(p) !== null && bedenSec(p, input.beden)) tekil.set(kod(p), p);
  }
  const topuklular = [...tekil.values()].filter((p) => /topuklu/.test(norm(p.name)));
  if (topuklu && topuklular.length) for (const p of [...tekil.values()]) if (!topuklular.includes(p)) tekil.delete(kod(p));
  // Kısa liste tek renge ya da tek tipe yığılmasın.
  const sirali = [...tekil.values()].sort((a, b) => puan(b, ana, input) - puan(a, ana, input) || kod(a).localeCompare(kod(b)));
  const sayac = new Map(), secilen = [], kalan = [];
  for (const p of sirali) {
    const k = `${p.product_type}|${norm(p.color)}`, n = sayac.get(k) ?? 0;
    sayac.set(k, n + 1);
    (n < 2 ? secilen : kalan).push(p);
  }
  // Dar bütçede çift kurulabilsin diye en ucuz iki aday her zaman listede.
  const ucuz = [...sirali].sort((a, b) => fiyat(a) - fiyat(b)).slice(0, 2);
  return [...new Set([...[...secilen, ...kalan].slice(0, ADAY), ...ucuz])];
}

const fiyatli = (p, size) => ({ code: kod(p), type: p.product_type, color: p.color, priceK: fiyat(p), ...(size && { size }) });

/**
 * Bütçe teşhisi, iki seçenek ve ortam değişimi için tam kombinler: [[{code}, {code, size}, {code, size}]], en iyi puanlı önce.
 * enUcuz: yalnızca en ucuz adaylar. onceki: uygunsa askıdaki parçalar da aday kalır.
 */
export async function secenekler(input, data, { maxK = null, enUcuz = false, onceki = [] } = {}) {
  const [ana] = await data.byCodes([input.code], { fresh: true });
  if (!ana || !grubu(ana.product_type)) return [];
  const exclude = [kod(ana), ...(input.owned ?? [])], liste = yuvalar(ana, input.istek);
  const eskiler = onceki.length ? await data.byCodes(onceki.map((p) => p.code), { fresh: true }) : [];
  const istemez = new Set(input.exclude.map(norm));
  const havuz = await Promise.all(liste.map(async (y) => {
    const tum = await adaylar(y, ana, input, data, { maxK, exclude });
    const ucuz = [...tum].sort((a, b) => fiyat(a) - fiyat(b));
    if (enUcuz) return ucuz.slice(0, 4).map((p) => ({ p, size: bedenSec(p, input.beden) }));
    const topuklu = davetMi(ana, input.istek) && y.grup === 'ayak' && tum.some((p) => /topuklu/.test(norm(p.name)));
    const kalan = eskiler.flatMap((p) => {
      const size = onceki.find((o) => o.code === kod(p)).size;
      return y.tipler.includes(p.product_type) && !istemez.has(norm(p.color)) && stokluBedenler(p).includes(size) && (!topuklu || /topuklu/.test(norm(p.name))) ? [{ p, size }] : [];
    });
    const yeni = [...new Set([...tum.slice(0, 8), ...(maxK === null ? [] : ucuz.slice(0, 2))])].filter((p) => !kalan.some((k) => kod(k.p) === kod(p)));
    return [...kalan, ...yeni.map((p) => ({ p, size: bedenSec(p, input.beden) }))];
  }));
  if (havuz.length !== 2) return [];
  return havuz[0].flatMap((a) => havuz[1].map((b) => [a, b])).filter(([a, b]) => kod(a.p) !== kod(b.p))
    .sort((x, y) => y.reduce((t, { p }) => t + puan(p, ana, input), 0) - x.reduce((t, { p }) => t + puan(p, ana, input), 0))
    .slice(0, 144).map((cift) => [{ code: kod(ana) }, ...cift.map(({ p, size }) => ({ code: kod(p), size }))]);
}

/** Geri dönülen ya da seçilen kombin şu anki kişi, ortam, renk ve beden koşullarına hâlâ uyuyor mu? */
export const uygunMu = (input, data) => async ({ missing }) => {
  const [ana, ...ekler] = await data.byCodes([input.code, ...missing.map((p) => p.code)], { fresh: true });
  if (ana?.groupcode !== input.code || ekler.length !== missing.length) return false;
  const yasak = yasaklar(ana, input.istek), istemez = new Set(input.exclude.map(norm));
  return ekler.every((p, i) => hedefler(ana).includes(p.gender) && !yasak.has(p.product_type) && !istemez.has(norm(p.color)) &&
    stokluBedenler(p).includes(missing[i].size) && (!input.beden || bedenSec(p, input.beden) === missing[i].size));
};

export async function recommend(input, data, { sec = llmSec } = {}) {
  if (!input.code) return { status: 'clarify' };
  const [ana] = await data.byCodes([input.code], { fresh: true });
  if (!ana || !grubu(ana.product_type)) return { status: 'no_match' };
  const limit = input.budgetK === null ? null : input.scope === 'all' ? input.budgetK - fiyat(ana) : input.budgetK;
  if (limit !== null && limit <= 0) return { status: 'no_match' };

  const liste = yuvalar(ana, input.istek), eski = input.previous?.items ?? [];
  const degisim = input.action === 'swap' || input.action === 'cheaper';
  const eskiler = eski.length ? await data.byCodes(eski.map((p) => p.code), { fresh: true }) : [];
  const eskiParca = (code) => eskiler.find((p) => kod(p) === code);

  // Her deneme bir sabit parça (yoksa null) ve doldurulacak yuvalardır.
  let denemeler;
  if (degisim) {
    if (eskiler.length !== 2) return { status: 'no_match' };
    const sirali = [...eskiler].sort((a, b) => fiyat(b) - fiyat(a)); // önce pahalı olan değişir
    const istenen = liste.find((y) => y.istenen);
    if (istenen) sirali.sort((a, b) => Number(grubu(b.product_type) === istenen.grup) - Number(grubu(a.product_type) === istenen.grup));
    denemeler = sirali.map((giden) => ({ giden, sabit: sirali.find((p) => p !== giden), yuvalar: [liste.find((y) => y.tipler.includes(giden.product_type)) ?? { grup: grubu(giden.product_type), tipler: [giden.product_type] }] }));
  } else {
    // "Siyah olmasın" gibi bir düzeltmede uygun kalan parça askıda kalsın.
    const istemez = new Set(input.exclude.map(norm));
    const kalan = eskiler.filter((p) => !istemez.has(norm(p.color)));
    denemeler = [];
    if (eskiler.length === 2 && kalan.length === 1) {
      const giden = eskiler.find((p) => p !== kalan[0]);
      denemeler.push({ sabit: kalan[0], yuvalar: [liste.find((y) => y.tipler.includes(giden.product_type)) ?? liste[1]] });
    }
    denemeler.push({ sabit: null, yuvalar: liste });
  }

  for (const { giden, sabit, yuvalar: hedef } of denemeler) {
    const bedenler = new Map(eski.map((p) => [p.code, p.size]));
    if (sabit && !stokluBedenler(sabit).includes(bedenler.get(kod(sabit)))) continue;
    let maxK = limit === null ? null : limit - (sabit ? fiyat(sabit) : 0);
    if (input.action === 'cheaper') maxK = Math.min(maxK ?? Infinity, fiyat(giden) - 1);
    const exclude = [...new Set([kod(ana), ...eski.map((p) => p.code), ...(input.owned ?? [])])]; // dolaptaki parça yeniden önerilmez
    const havuz = await Promise.all(hedef.map((y) => adaylar(y, ana, input, data, { maxK, exclude })));
    if (havuz.some((h) => !h.length)) continue;

    const uygun = (parcalar) => new Set(parcalar.map(kod)).size === hedef.length && (maxK === null || parcalar.reduce((t, p) => t + fiyat(p), 0) <= maxK);
    const kural = () => {
      const ciftler = hedef.length === 1 ? havuz[0].map((p) => [p]) : havuz[0].flatMap((a) => havuz[1].map((b) => [a, b]));
      return ciftler.filter(uygun).sort((x, y) => y.reduce((t, p) => t + puan(p, ana, input), 0) - x.reduce((t, p) => t + puan(p, ana, input), 0))[0];
    };
    const yedek = kural();
    if (!yedek) continue; // bütçeye sığan çift yok, LLM'e sormaya gerek yok
    let secim = null, kaynak = 'llm';
    try {
      const nolar = await sec({ ana, sabit, istek: input.istek, exclude: input.exclude, renkler: input.profile?.colors ?? [], maxK, havuz });
      secim = nolar?.length === hedef.length ? nolar.map((n, i) => havuz[i][n]) : null;
    } catch (err) { console.warn('LLM seçimi alınamadı, kural kullanılıyor:', err.name); }
    if (!secim?.every(Boolean) || !uygun(secim)) { secim = yedek; kaynak = 'kural'; }

    // Son söz canlı katalogda: stok ya da fiyat değiştiyse bu öneri gösterilmez.
    const taze = await data.byCodes(secim.map(kod), { fresh: true });
    if (taze.length !== secim.length) continue;
    const parca = (p, size) => ({ code: kod(p), size, color: p.color, in_stock: true });
    const yeni = taze.map((p) => parca(p, bedenSec(p, input.beden)));
    if (yeni.some((p) => !p.size) || !uygun(taze)) continue;
    // Askıdaki sıra korunur: değişen parça eskisinin yerine gelir.
    const items = !sabit ? yeni : eski.map((p) => (p.code === kod(sabit) ? parca(sabit, p.size) : yeni[0]));
    const extraK = [...taze, ...(sabit ? [sabit] : [])].reduce((t, p) => t + fiyat(p), 0);
    const urunler = new Map([...taze, ...(sabit ? [sabit] : [])].map((p) => [kod(p), p]));
    const gorunum = { status: 'within', existing: [fiyatli(ana)], missing: items.map((p) => fiyatli(urunler.get(p.code), p.size)), extraK, totalK: extraK + fiyat(ana), scope: input.scope };
    return { status: 'ok', anchor: kod(ana), items, extraK, totalK: gorunum.totalK, kaynak, gorunum };
  }
  return { status: 'no_match' };
}
