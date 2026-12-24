import { gecerliKod, istekCoz, kurus } from './llm.mjs';

export const norm = s => String(s ?? '').toLocaleLowerCase('tr-TR').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '');
const renkler = ['siyah', 'beyaz', 'gri', 'kırmızı', 'lacivert', 'mavi', 'yeşil', 'bej', 'kahverengi', 'pembe', 'sarı', 'mor', 'turuncu', 'bordo', 'krem', 'gümüş', 'altın', 'haki', 'antrasit', 'turkuaz', 'lila', 'taba', 'fuşya'];
const para = /(?<![\w.,])(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*(?:tl\b|₺|lira)/u;
const etiket = /\[\[[\s\S]*?(?:\]\]|$)/g;
const hassas = /\S+@\S+|(?:\d[\s()-]*){10,}|https?:\/\/\S+|\b(?:sk-|Bearer\s+)\S+|\bu_\d+\b/iu;
const soru = question => ({ action: 'clarify', question });

function yerelNiyet(temiz, context) {
  const metin = norm(temiz);
  if (/^(merhaba|selam|hello|hi|hey|gunaydin|iyi gunler)[!.\s]*$/.test(metin)) return { action: 'hello' };
  if (!temiz || hassas.test(temiz)) return soru('Yalnızca istediğin parçayı ve varsa bütçeni yazabilir misin?');
  if (/^[\d\s.,]+$/.test(metin)) return soru('Bu sayı beden mi, bütçe mi? Örneğin “38 numara” veya “2.000 TL” yaz.');

  const action = /ucuzlat|daha ucuz|daha ekonomik|daha uygun fiyat|daha hesapli/.test(metin) ? 'cheaper' : /degistir|yerine/.test(metin) ? 'swap' : 'build';
  let code = temiz.match(/\bMP\d{1,15}\b/i)?.[0].toUpperCase() ?? null;
  if (!code && /\bsepet/.test(metin)) {
    const cart = Array.isArray(context.cart) ? context.cart : [];
    const codes = [...new Set(cart.map(p => p?.code).filter(gecerliKod))];
    if (codes.length !== 1) return soru('Sepetindeki hangi parçayı baz alayım? Ürün kodunu yazabilir misin?');
    code = codes[0];
  }
  const amount = metin.match(para);
  if (amount && (/[-−]\s*$/.test(metin.slice(0, amount.index)) || para.test(metin.slice(amount.index + amount[0].length)))) {
    return soru('Tek bir negatif olmayan TL bütçesi yazabilir misin?');
  }
  if (!amount && /\d[\d.,]*\s*(?:tl\b|₺|lira)/.test(metin)) return soru('Bütçeyi rakamla yazar mısın? Örneğin 2.000 TL.');
  const size = metin.replace(para, ' ').match(/\b(\d{2}|xxs|xs|s|m|l|xl|xxl)\s*(?:numara|beden)|\b(?:ayakkabi|bedenim|beden|numaram|numara)\s*[:=]?\s*(\d{2}|xxs|xs|s|m|l|xl|xxl)\b/u);
  const beden = (size?.[1] ?? size?.[2])?.toUpperCase() ?? null;
  const butce = amount ? Number(amount[1].replaceAll('.', '')) + Number(`0.${amount[2] ?? '0'}`) : null;
  const scope = /hepsi dahil|her sey dahil|toplam|tumu dahil|tum kombin dahil/.test(metin) ? 'all'
    : /\bek\b|ilave|ekstra/.test(metin) ? 'extra' : null;
  const exclude = [];
  let renk = null;
  for (const color of renkler) {
    const match = metin.match(new RegExp(`\\b${norm(color)}\\b(\\s+(?:olmasin|haric|istemiyorum|disinda))?`));
    if (match?.[1]) exclude.push(color);
    else if (match) renk ??= color;
  }
  const ortam = /ofis|toplanti|is gorusmesi/.test(metin) ? 'ofis' : /dugun|davet|nisan|aksam/.test(metin) ? 'davet'
    : /gunluk|gundelik|rahat/.test(metin) ? 'günlük' : /\bspor\b/.test(metin) ? 'spor' : null;
  const kime = /hediye/.test(metin) ? 'hediye' : /kendime|kendim icin/.test(metin) ? 'kendime' : null;
  const parca = temiz.toLocaleLowerCase('tr-TR').match(/ayakkabı|elbise|kolye|gömlek|jean|etek|pantolon|ceket|çanta|tişört/)?.[0] ?? null;
  return { action, code, scope, beden, exclude, istek: { butce, renk, ortam, kime, parca } };
}

export async function niyetCoz(message, resolve = istekCoz, context = {}) {
  const temiz = message.replace(etiket, ' ').trim();
  const intent = yerelNiyet(temiz, context);
  if (!intent.istek) return intent;
  const modelText = temiz.replace(/\bMP\d+\b/gi, '').trim();
  if (modelText) {
    try {
      const fields = await resolve(modelText);
      for (const key of Object.keys(intent.istek)) {
        if (key === 'renk' && intent.exclude.length) continue;
        if (key === 'butce' && intent.beden && !/butce|lira|₺|\btl\b/.test(norm(modelText))) continue;
        intent.istek[key] ??= fields[key] ?? null;
      }
    } catch { /* Model yoksa açık ifadeleri yerelde çöz. */ }
  }
  intent.budgetK = kurus(intent.istek.butce);
  if (intent.istek.butce !== null && intent.budgetK === null) return soru('Geçerli bir TL tutarı yazabilir misin?');
  return intent;
}

// Eski takım modüllerinin kullandığı senkron arayüz.
export function istegiAyir(message, context = {}, previous = null) {
  const intent = yerelNiyet(message.replace(etiket, ' ').trim(), context);
  if (!intent.istek) return { soru: intent.question ?? 'Hangi parçayı kombinleyelim?' };
  const parca = intent.code ?? (gecerliKod(context.product) ? context.product : previous?.istek.parca ?? null);
  const last = previous?.istek.parca === parca ? previous : null;
  const istek = { ...intent.istek, parca };
  for (const key of Object.keys(istek)) istek[key] ??= last?.istek[key] ?? null;
  return { istek, avoid: [...new Set([...(last?.avoid ?? []), ...intent.exclude.map(norm)])], beden: intent.beden ?? last?.beden ?? null };
}
