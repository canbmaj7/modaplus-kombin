import { istekCoz } from './llm.mjs';

const renkler = /siyah|beyaz|gri|kırmızı|lacivert|mavi|yeşil|bej|kahverengi|pembe|sarı|mor|turuncu|bordo|krem/gu;
const para = /(?:^|[^\d.,])(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*(?:tl\b|₺|lira)/u;
const etiket = /\[\[[\s\S]*?(?:\]\]|$)/g;
const hassas = /\S+@\S+|(?:\d[\s()-]*){10,}|https?:\/\/\S+|\b(?:sk-|Bearer\s+)\S+|\bu_\d+\b/iu;

export async function niyetCoz(message, resolve = istekCoz) {
  const temiz = message.replace(etiket, ' ').trim();
  const metin = temiz.toLocaleLowerCase('tr-TR');
  if (/^(merhaba|selam|hey|günaydın|iyi günler)[!.\s]*$/u.test(metin)) return { action: 'hello' };
  if (!temiz || hassas.test(temiz)) return { action: 'clarify' };

  const action = /ucuz|uygun fiyat|hesaplı/.test(metin) ? 'cheaper' : /değiştir|yerine/.test(metin) ? 'swap' : 'build';
  const code = temiz.match(/\bMP\d{1,15}\b/i)?.[0].toUpperCase() ?? null;
  const modelText = temiz.replace(/\bMP\d+\b/gi, '').trim();
  let fields = {};
  if (modelText) {
    try { fields = await resolve(modelText); } catch { /* Model yoksa açık ifadeleri yerelde çöz. */ }
  }
  const amount = metin.match(para);
  const size = metin.replace(para, ' ').match(/(?:^|\s)(\d{2}|xs|s|m|l|xl|xxl)\s*(?:numara|beden)|(?:ayakkabı|beden|numara)\s*[:=]?\s*(\d{2}|xs|s|m|l|xl|xxl)\b/u);
  const beden = (size?.[1] ?? size?.[2])?.toUpperCase() ?? null;
  const butce = amount ? Number(amount[1].replaceAll('.', '')) + Number(`0.${amount[2] ?? '0'}`)
    : beden && !/bütçe|lira|₺|\btl\b/.test(metin) ? null : fields.butce ?? null;
  const budgetK = butce === null ? null : Math.round(butce * 100);
  if (budgetK !== null && !Number.isSafeInteger(budgetK)) return { action: 'clarify' };
  const scope = /hepsi dahil|her şey dahil|toplam|tümü dahil/.test(metin) ? 'all'
    : /\bek\b|ilave|ekstra/.test(metin) ? 'extra' : null;
  const exclude = [];
  let renk = null;
  for (const match of metin.matchAll(renkler)) {
    const sonu = metin.slice(match.index + match[0].length);
    if (/^\s*(olmasın|hariç|istemiyorum|dışında)/u.test(sonu)) exclude.push(match[0]);
    else renk ??= match[0];
  }
  return {
    action, code, scope, budgetK, beden, exclude,
    istek: {
      butce, renk: renk ?? (exclude.length ? null : fields.renk ?? null),
      ortam: fields.ortam ?? metin.match(/ofis|davet|gündelik|günlük|düğün|spor/)?.[0] ?? null,
      kime: fields.kime ?? null,
      parca: fields.parca ?? metin.match(/ayakkabı|elbise|kolye|gömlek|jean|etek|pantolon|ceket|çanta|tişört/)?.[0] ?? null,
    },
  };
}
