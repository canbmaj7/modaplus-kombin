// Sohbet adımları: dolap, renk tercihi, bütçe onayı, geri al, iki seçenek ve ortam değişimi.
// Hesap ve doğrulama bot/data/wardrobe.mjs ile styling.mjs içinde (Sahra), aday kombinler index.mjs içinde; burası ikisini sohbete bağlar.
// bot/server.mjs sırası: once() -> niyet -> oner() -> kombinYaniti -> bitir(). ek nesnesi yalnızca o oturumda durur.
import { norm } from '../intent.mjs';
import { yanit } from '../reply.mjs';
import { compareOutfits, wardrobeTurn } from '../data/wardrobe.mjs';
import { choose, duel, explain, passport, remember, transform, undo } from '../data/styling.mjs';
import { hedefler, secenekler, uygunMu } from './index.mjs';

const SINIRSIZ = Number.MAX_SAFE_INTEGER;
const RENKLER = ['siyah', 'beyaz', 'gri', 'kırmızı', 'lacivert', 'mavi', 'yeşil', 'bej', 'kahverengi', 'pembe', 'sarı', 'mor', 'turuncu', 'bordo', 'krem'];
const TERCIH = new RegExp(`\\b(${RENKLER.map((r) => norm(r).replace(/t$/, '[td]')).join('|')})[a-z]{0,3}\\s+(?:(?:cok|hic|pek)\\s+)?(severim|seviyorum|sevmem|sevmiyorum|giymem|giymiyorum)\\b`, 'g');
const tl = (k) => `${(k / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TL`;
const sor = (...metinler) => metinler.map((m) => ` [[sor:${m}]]`).join('');
const say = (liste) => liste.join(', ').replace(/, ([^,]*)$/, ' ve $1');
const buyuk = (s) => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);
const de = (metin) => yanit(true, 'clarify', metin);

export const yeni = () => ({ owned: [], likes: [], avoid: [], stack: [], haric: [], son: null, pending: null, pair: null, soru: null });

const sakla = ({ code, istek, beden, budgetK, scope, exclude }) => ({ code, istek, beden, budgetK, scope, exclude });
const eski = (last) => (last ? sakla(last) : { code: null, istek: {}, beden: null, budgetK: null, scope: null, exclude: [] });
const tekrar = (last, ek = {}) => ({ ...sakla(last), action: 'build', previous: last.result, ...ek });
const gecmisiSil = (ek) => Object.assign(ek, { stack: [], haric: [], son: null });

function renkTercihi(metin, ek) {
  const bulunan = [...metin.matchAll(TERCIH)];
  for (const [, kok, fiil] of bulunan) {
    const renk = RENKLER.find((r) => norm(r).slice(0, -1) === kok.slice(0, -1));
    ek.likes = ek.likes.filter((r) => r !== renk);
    ek.avoid = ek.avoid.filter((r) => r !== renk);
    (/^sev(erim|iyorum)$/.test(fiil) ? ek.likes : ek.avoid).push(renk);
  }
  return { var: bulunan.length > 0, yalniz: !metin.replace(TERCIH, ' ').replace(/\b(ben|ve|ama|renk|rengi)\b/g, ' ').trim() };
}

async function dolap(message, ek, last, context, data) {
  // Benzerler baktığı ürünün hedef grubundan gelsin; ürün yoksa çocuk ürünleri çıkmasın.
  const search = async (o) => {
    const code = context.product ?? last?.code, [ana] = code ? await data.byCodes([code]) : [];
    return data.search({ ...o, groups: ana ? hedefler(ana) : ['kadin', 'erkek', 'unisex'] });
  };
  const once = ek.owned, tur = await wardrobeTurn(message, once, { byCodes: data.byCodes, search });
  if (!tur) return null;
  const durum = { input: eski(last), result: last?.result ?? null };
  if (tur.status === 'clarify') {
    // Benzer ürün sahiplik değildir: müşteri kendi parçasını düğmeyle ya da koduyla onaylar.
    return { ...durum, cevap: de(tur.matches?.length ? `Bunlardan biri seninki mi? ${tur.matches.join(', ')}. Yalnızca aynısıysa seç.${sor(...tur.matches.map((c) => `${c} bende`))}` : tur.text) };
  }
  if (tur.status === 'list') {
    if (!once.length) return { ...durum, cevap: de('Dolabın şimdilik boş. “Siyah elbisem var” yazabilir ya da ürün sayfasında “Bu parça bende” diyebilirsin.') };
    const adlar = (await data.byCodes(once)).map((p) => p.name);
    return { ...durum, cevap: de(`Dolabında ${once.length} parça var: ${adlar.join(', ')}. Hangisini tamamlayalım?${sor(...once.slice(-4).map((c) => `${c} ile ne yakışır?`))}`) };
  }
  ek.owned = tur.owned;
  const eklenen = tur.owned.find((c) => !once.includes(c));
  // Askıdaki öneri artık müşterideyse eski tutar ve geçmiş geçersizdir.
  const etkiler = !!last?.result?.items.some((p) => p.code === eklenen);
  if (etkiler) { gecmisiSil(ek); durum.result = null; }
  const input = { ...durum.input, code: durum.input.code ?? eklenen ?? null };
  if (eklenen) return { ...durum, input, cevap: de(`Dolabına ekledim, bir daha önermem.${etkiler ? ' Kombini buna göre yenileyelim mi?' : ' Bunu tamamlayalım mı?'}${sor(`${etkiler ? last.code : eklenen} ile ne yakışır?`)}`) };
  return { ...durum, cevap: de(tur.owned.length === once.length ? 'Bu değişiklik dolabını etkilemedi.' : tur.owned.length ? 'Dolabından çıkardım.' : 'Dolabın artık boş.') };
}

/** Mesajı niyet çözümünden önce okur. cevap: hemen dön; input: bu istekle sürdür; mod: oner() bunu yapar; null: normal akış. */
export async function once({ message, context = {}, last, ek }, data) {
  const { pending, pair, soru } = ek;
  Object.assign(ek, { pending: null, pair: null, soru: null }); // teklif yalnızca hemen sonraki mesajda geçerli
  const metin = norm(message).replace(/[.,!?'’“”"]/g, ' ').replace(/\s+/g, ' ').trim();
  const durum = { input: eski(last), result: last?.result ?? null };
  const ayniUrun = (code) => !context.product || context.product === code;

  if (pending && /^(evet|olur|tamam|onayliyorum)( butcemi guncelle)?$/.test(metin)) {
    if (!ayniUrun(pending.input.code)) return { ...durum, cevap: de('O teklif başka bir ürün içindi. Bu ürün için bütçeni yazar mısın?') };
    return { input: { ...pending.input, budgetK: pending.amountK } };
  }
  if (pending && /^(hayir|olmaz|istemem|vazgec)( ayni kalsin)?$/.test(metin)) {
    return { ...durum, cevap: de(`Bütçen ${tl(pending.input.budgetK)} olarak kaldı. Başka bir parçayla ya da renkle deneyelim mi?`) };
  }
  if (pair) {
    const no = /^(1|birinci(yi|si|sini)?|ilki(ni)?)( sec| seciyorum| olsun)?$/.test(metin) ? 0 : /^(2|ikinci(yi|si|sini)?)( sec| seciyorum| olsun)?$/.test(metin) ? 1 : -1;
    if (no >= 0 && ayniUrun(pair.input.code)) return { input: pair.input, mod: 'sec', ...choose(pair.sonuc, no) };
  }
  if (soru && /^(renk|parca|fiyat)[a-z]*( begendim)?$/.test(metin)) {
    if (metin.startsWith('renk')) {
      ek.likes = [...new Set([...ek.likes, ...soru])];
      ek.avoid = ek.avoid.filter((r) => !soru.includes(r));
      return { ...durum, cevap: de(`Not aldım: ${say(soru)}. Sonraki önerilerde bu renklere öncelik veririm.`) };
    }
    return { ...durum, cevap: de(metin.startsWith('fiyat') ? `Fiyat senin için önemli. Daha ucuzuna da bakayım mı?${sor('Daha ucuz olsun')}` : 'Güzel, bu parçaları askıda tutuyorum. Değiştirmek istediğin olursa söyle.') };
  }

  const gardirop = await dolap(message, ek, last, context, data);
  if (gardirop) return gardirop;

  if (/^(renk )?tercihlerimi (sil|temizle|unut)$/.test(metin)) {
    Object.assign(ek, { likes: [], avoid: [] });
    return { ...durum, cevap: de('Renk tercihlerini sildim.') };
  }
  const tercih = renkTercihi(metin, ek);
  if (tercih.var && tercih.yalniz) {
    const ozet = [ek.likes.length && `sevdiklerin ${say(ek.likes)}`, ek.avoid.length && `istemediklerin ${say(ek.avoid)}`].filter(Boolean).join('; ');
    return { ...durum, cevap: de(`Not aldım: ${ozet}.${last?.code ? ` Kombini buna göre yenileyelim mi?${sor(`${last.code} ile ne yakışır?`)}` : ''}`) };
  }

  if (/^(geri al|geri don|onceki(ne| kombine) don|onceki kombin)$/.test(metin)) {
    if (ek.stack.length < 2 || !last?.result) return { ...durum, cevap: de('Geri dönebileceğim önceki bir kombin yok.') };
    return { mod: 'geri', input: tekrar(last) };
  }
  if (/\b(iki|2) (farkli )?(secenek|gorunum|kombin)\b|\bkarsilastir/.test(metin)) return { mod: 'iki' };
  if (last?.result && ek.son && /\b(uyarla|donustur|cevir)/.test(metin)) return { mod: 'uyarla' };
  return null;
}

const sonuc = (gorunum, input, ekler = {}) => ({
  status: 'ok', anchor: input.code, extraK: gorunum.extraK, totalK: gorunum.totalK, gorunum, input,
  items: gorunum.missing.map(({ code, size, color }) => ({ code, size, color, in_stock: true })), ...ekler,
});
const parcalar = (g) => say(g.missing.map((p) => `${p.color} ${p.type}`.toLocaleLowerCase('tr-TR')));

/** recommend() yerine çağrılır; aynı sonucu ya da doğrudan gösterilecek { cevap } döner. */
export async function oner(ham, data, { ek, tur, izin = false, recommend }) {
  // Kişisel tercih ve dolap hediyeye karışmaz.
  const hediye = ham.istek.kime === 'hediye';
  const renk = passport({ profile: ham.profile, personalize: izin, gift: hediye, ...(!hediye && { likes: ek.likes, avoid: ek.avoid }) });
  const kosullu = (h, exclude = h.exclude) => ({
    ...h, exclude: [...new Set([...exclude, ...renk.avoid])], owned: hediye ? [] : ek.owned, profile: { ...h.profile, colors: renk.colors },
    istek: { ...h.istek, renk: renk.avoid.some((r) => norm(r) === norm(h.istek.renk)) ? null : h.istek.renk },
  });
  const input = kosullu(ham);
  if (!input.code) return recommend(input, data);
  // Sabit parça bugüne kadarki hesapta olduğu gibi ek tutara girmez. Renk yasağı secenekler() ve uygunMu() içinde uygulanır.
  const ortak = { owned: [input.code], fixed: [input.code], budgetK: input.budgetK ?? SINIRSIZ, scope: input.scope };

  if (tur?.mod === 'geri') {
    // "Siyah olmasın"ı geri almak o kuralı da geri alır; açıkça sevilmeyen renk, bütçe, ortam ve beden geçerli kalır.
    const exclude = ek.haric.at(-2) ?? [];
    const r = await undo(ek.stack, ortak, uygunMu(kosullu({ ...ham, istek: { ...ham.istek, parca: null } }, exclude), data), data);
    if (r.status !== 'restored') return { cevap: de('Önceki kombin artık stoğa, bütçene ya da koşullarına uymuyor. Askıdakini koruyorum.') };
    return sonuc(r.result, { ...ham, exclude }, { renk, yigin: r.stack, basa: 'Önceki kombine döndüm.' });
  }
  if (tur?.mod === 'sec') {
    const { missing } = tur.selected;
    const r = await compareOutfits({ ...ortak, options: [[{ code: input.code }, ...missing.map(({ code, size }) => ({ code, size }))]] }, data);
    if (r.status !== 'within' || !(await uygunMu(input, data)(r))) return { cevap: de(`Bu seçenek az önce değişti, artık doğrulayamıyorum. Yeniden bakayım mı?${sor('İki seçenek göster')}`) };
    return sonuc(r, ham, { renk, sona: `${tur.question}${sor('Renkleri', 'Parçaları', 'Fiyatı')}`, soru: [...new Set(r.missing.map((p) => p.color.toLocaleLowerCase('tr-TR')))] });
  }
  const maxK = input.budgetK === null || input.scope === 'all' ? null : input.budgetK;
  if (tur?.mod === 'iki') {
    const liste = await secenekler(input, data, { maxK });
    // En iyi kombinin karşısına önce hiç ortak parçası olmayanlar gelsin.
    const ortakVar = (o) => o.slice(1).some((p) => liste[0].some((q) => q.code === p.code));
    const options = [...liste.slice(0, 1), ...liste.slice(1).filter((o) => !ortakVar(o)), ...liste.slice(1).filter(ortakVar)];
    const pair = await duel({ ...ortak, options }, data);
    if (pair.status !== 'duel') return { cevap: yanit(true, 'no_match', 'Bu koşullarda birbirinden farklı iki seçenek çıkaramadım. Bütçeyi ya da rengi değiştirelim mi?') };
    ek.pair = { sonuc: pair, input: { ...sakla(ham), action: 'build', previous: ham.previous } };
    const [a, b] = pair.looks;
    return { cevap: de(`Birinci: ${parcalar(a)}, ek tutar ${tl(a.extraK)}.\nİkinci: ${parcalar(b)}, ek tutar ${tl(b.extraK)}.\nHangisi?${sor('Birinciyi seç', 'İkinciyi seç')}`) };
  }
  if (tur?.mod === 'uyarla' && ham.previous && ek.son?.existing[0].code === input.code) {
    const previous = { ...ek.son, scope: input.scope, amountK: input.scope === 'all' ? ek.son.totalK : ek.son.extraK };
    const options = await secenekler(input, data, { maxK, onceki: ham.previous.items });
    const r = await transform({ ...ortak, options, previous }, data);
    if (r.status !== 'transformed') return { status: 'no_match' };
    return sonuc(r.result, { ...ham, action: r.changes === 1 ? 'swap' : 'build' }, { renk, basa: r.changes === 1 ? 'Tek parça değiştirerek uyarladım.' : 'İki parçayı da değiştirdim.' });
  }

  const result = await recommend(input, data);
  if (result?.status === 'no_match' && input.action === 'build' && input.budgetK !== null) {
    // Neden bütçe mi? Yalnızca fiyat sınırını kaldırıp bak; sınırı ancak müşteri onaylarsa değiştir.
    const teklif = await secenekler(input, data, { enUcuz: true }).then((options) => compareOutfits({ ...ortak, options }, data)).catch(() => null);
    if (teklif?.status === 'confirm') {
      ek.pending = { amountK: teklif.amountK, input: { ...sakla(ham), action: 'build', previous: ham.previous } };
      return { cevap: de(teklif.text + sor('Evet, bütçemi güncelle', 'Hayır, aynı kalsın')) };
    }
  }
  return result?.status === 'ok' ? { ...result, renk } : result;
}

function neden(result, ek) {
  const e = explain(result.gorunum, result.renk);
  if (!e) return '';
  const yeniler = new Set(result.gorunum.missing.map((p) => p.color.toLocaleLowerCase('tr-TR')));
  const sevilen = e.explicit.filter((r) => yeniler.has(r)), gecmis = e.history.filter((r) => yeniler.has(r));
  return [
    ek.owned.includes(result.gorunum.existing[0].code) && 'Ana parça dolabından, ek tutara girmedi.',
    `Renkler: ${say(e.palette)}.`,
    sevilen.length && `${buyuk(say(sevilen))} sevdiğini söylemiştin.`,
    gecmis.length && `${buyuk(say(gecmis))} alışveriş geçmişinde öne çıkıyor.`,
  ].filter(Boolean).join(' ');
}

/** Cevap doğrulandıktan sonra: kombini geçmişe yazar, gerekçeyi ekler. */
export function bitir(response, result, input, ek) {
  if (!result.gorunum) return response;
  if (result.yigin) { ek.stack = result.yigin; ek.haric = ek.haric.slice(0, result.yigin.length); }
  else {
    if (ek.stack.length && ek.stack[0][0].code !== result.gorunum.existing[0].code) gecmisiSil(ek);
    const stack = remember(ek.stack, result.gorunum);
    if (stack !== ek.stack) { ek.stack = stack; ek.haric = [...ek.haric, input.exclude].slice(-stack.length); }
  }
  ek.son = result.gorunum;
  ek.soru = result.soru ?? null;
  const [metin, isaret = ''] = response.reply.split('\n[[stil:');
  return { reply: `${[result.basa, metin, neden(result, ek), result.sona].filter(Boolean).join(' ')}${isaret && `\n[[stil:${isaret}`}` };
}
