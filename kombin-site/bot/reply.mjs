import { gecerliBeden, gecerliKod } from './llm.mjs';
import { norm } from './intent.mjs';
const fiyat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
const tl = k => `${fiyat.format(k / 100)} TL`;
const tutar = k => Number.isSafeInteger(k) && k >= 0;

export function yanit(v2, status, text, data = {}) {
  const meta = { status, anchor: null, changed: null, deltaK: null, remainingK: null, scope: null, ...data };
  return { reply: v2 ? `${text}\n[[stil:v2:${JSON.stringify(meta)}]]` : text };
}

export function netlestir(v2, input) {
  const limit = input.budgetK === null ? '' : `${input.scope === 'all' ? 'Toplam' : 'Ek'} bütçen ${tl(input.budgetK)}. `;
  if (!input.code) return yanit(v2, 'clarify', `${limit}Hangi ürünü sabit tutalım? Ürün sayfasını açabilir veya ürün kodunu yazabilirsin.`);
  if (input.budgetK === null) return yanit(v2, 'clarify', 'Bu ürünü sabit tutalım. Ek parçalar için bir bütçen var mı?');
  return yanit(v2, 'error', `${limit}Şu an stok ve fiyatları doğrulayamıyorum. Biraz sonra tekrar deneyebilir misin?`);
}

// Yalnızca motorun doğruladığı sonuçlar kart ve sepet işlemi üretebilir.
export function kombinYaniti(v2, input, result, legacy = false) {
  const { anchor, items, extraK, totalK } = result;
  const code = typeof anchor === 'string' ? anchor : anchor?.code;
  const avoid = new Set(input.exclude.map(norm));
  if (!gecerliKod(code) || (input.code && input.code !== code) || !Array.isArray(items) ||
      (legacy ? items.length < 1 || items.length > 3 : items.length !== 2) ||
      !tutar(extraK) || (!legacy && (!tutar(totalK) || extraK > totalK)) ||
      items.some(p => !gecerliKod(p?.code) || p.in_stock !== true || !gecerliBeden(p.size) ||
        p.stock_count === 0 || avoid.has(norm(p.color))) ||
      new Set([code, ...items.map(p => p.code)]).size !== items.length + 1) throw new Error('Geçersiz kombin');

  const scope = input.budgetK === null ? null : input.scope;
  const remainingK = scope ? input.budgetK - (scope === 'all' ? totalK : extraK) : null;
  if (remainingK !== null && remainingK < 0) throw new Error('Bütçe aşıldı');
  let changed = null, deltaK = null;
  if (input.action === 'swap' || input.action === 'cheaper') {
    const old = input.previous;
    const yeni = items.filter(p => !old.items.some(q => q.code === p.code && q.size === p.size));
    if (yeni.length !== 1 || old.items.some(q => q.code === yeni[0].code)) throw new Error('Sabit parçalar değişti');
    changed = yeni[0].code;
    deltaK = extraK - old.extraK;
    if (input.action === 'cheaper' && deltaK >= 0) throw new Error('Daha ucuz değil');
  }
  const cards = items.map(p => `${p.code} [[sepet:${p.code}:${p.size}]]`);
  const kazanc = deltaK < 0 ? ` Tasarrufun ${tl(-deltaK)}.` : '';
  const toplam = legacy ? '' : `, toplam ${tl(totalK)}`;
  const isaret = legacy ? ` [[kombin:${items.map(p => `${p.code}:${p.size}`).join(',')}]]` : '';
  const text = `${code} sabit. ${cards.join(' ve ')} ile ek tutar ${tl(extraK)}${toplam}.${kazanc}${isaret}`;
  return yanit(v2, 'ok', text, { anchor: code, changed, deltaK, remainingK, scope });
}
