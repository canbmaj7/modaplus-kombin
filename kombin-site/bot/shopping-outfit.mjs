import { slotOf } from './engine/search.mjs';
import { readSizes } from './shopping-turn.mjs';
import { gecerliKod, gecerliBeden } from './llm.mjs';

const currency = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
export const tl = k => `${currency.format(k / 100)} TL`;
export const answer = (reply, cards = [], suggestions = [], status = 'ok') => ({ reply, cards, suggestions, status });
export const ask = (reply, suggestions) => answer(reply, [], suggestions, 'clarify');
export const noStock = () => answer('Bu ürünün seçilen bedenini veya güncel stoğunu doğrulayamadım. Başka bir ürün seçebilir misin?', [], [], 'no_match');

function summarise(result, previous, swapSlot, budget) {
  const { anchor, items, extraK, totalK } = result;
  const sum = items.reduce((n, item) => n + item.priceK, 0);
  const products = anchor.owned ? items : [anchor, ...items];
  const spent = budget?.scope === 'all' ? totalK : extraK;
  if (!items.length || items.length > 2 || !Number.isSafeInteger(totalK) || sum !== extraK ||
      totalK !== sum + (anchor.owned ? 0 : anchor.priceK) || (budget && spent > budget.limitK) ||
      new Set(products.map(p => p.code)).size !== products.length || products.some(p =>
        !gecerliKod(p.code) || !Number.isSafeInteger(p.priceK) || p.priceK < 0 || !p.in_stock || p.stock_count === 0) ||
      items.some(p => !gecerliBeden(p.size))) throw new Error('Geçersiz teklif');
  if (swapSlot && (anchor.code !== previous.anchor.code || items.length !== previous.items.length ||
      previous.items.some(old => !items.some(p => p.slot === old.slot &&
        (old.slot === swapSlot ? p.code !== old.code : p.code === old.code && p.size === old.size))))) throw new Error('Sabit parça değişti');
  const cards = products.map(p => ({ code: p.code, name: p.name, group: p.group, color: p.color, type: p.type,
    size: p.size ?? null, priceK: p.priceK, role: p === anchor ? 'anchor' : 'item', changed: !!swapSlot && p.slot === swapSlot }));
  const changed = items.find(p => p.slot === swapSlot);
  let reply = changed ? `Yalnızca ${changed.type.toLocaleLowerCase('tr')} değişti. ` : '';
  reply += anchor.owned ? `Dolabındaki parça hariç alışveriş tutarı ${tl(extraK)}.`
    : `${anchor.color} ${anchor.type.toLocaleLowerCase('tr')} sabit. Ek tutar ${tl(extraK)}, toplam ${tl(totalK)}.`;
  if (changed && extraK !== previous.extraK) reply += ` ${tl(Math.abs(extraK - previous.extraK))} ${extraK < previous.extraK ? 'daha az' : 'daha fazla'}.`;
  if (budget) reply += ` Kalan bütçe ${tl(budget.limitK - spent)}.`;
  return answer(reply, cards, items.map(p => `Sadece ${p.type.toLocaleLowerCase('tr')} değiştir`));
}

// A failed revision must not mutate the last verified outfit or its constraints.
export async function buildOutfit(state, turn, anchor, { recommend, data }, resume = null) {
  const { outfitTypes, sizeSlots } = await import('./engine/index.mjs');
  const swapping = turn.swap || !!resume?.swapSlot;
  const previous = swapping ? state.result : null;
  if (swapping && !previous) return ask('Henüz bir kombin seçmedik. Hangi parçayla başlayalım?');
  if (swapping) anchor = previous.anchor;
  const slots = turn.parts.map(p => p.slot);
  const swapSlot = resume?.swapSlot ?? (swapping ? (slots[0] ?? (previous.items.length === 1 ? previous.items[0].slot : null)) : null);
  if (swapping && (!previous.items.some(p => p.slot === swapSlot) || slots.length > 1)) {
    return ask('Hangi tek parçayı değiştireyim?', previous.items.map(p => `Sadece ${p.type.toLocaleLowerCase('tr')} değiştir`));
  }
  const requested = turn.parts.filter(p => p.type !== anchor.type).map(p => p.type);
  const targets = previous?.items.map(p => p.type) ?? resume?.targets ?? (requested.length ? requested :
    outfitTypes(anchor.type, anchor.group, state.occasion, state.season));
  if (!targets?.length || targets.length > 2 || new Set(targets.map(slotOf)).size !== targets.length) {
    return ask('Bir veya iki farklı tamamlayıcı seçebilir misin? Örneğin pantolon ve ayakkabı.');
  }
  const expected = resume?.slots ?? sizeSlots(targets);
  const sizes = readSizes(turn, expected) ?? (resume?.sizes && readSizes(turn, sizeSlots(targets)));
  if (!sizes) return ask('Hangi beden hangi parçaya ait? Örneğin “pantolon 32, ayakkabı 40”.');
  const sizeBySlot = { ...state.sizes, ...resume?.sizes, ...sizes };
  const oldBudget = resume?.budget ?? state.outfitBudget;
  const limitK = turn.maxK ?? oldBudget?.limitK;
  const budget = limitK == null ? null : { limitK, scope: turn.scope ?? oldBudget?.scope ?? 'extra' };
  const colorBySlot = { ...resume?.colors };
  const target = swapSlot ?? (requested.length === 1 ? slotOf(requested[0]) : null);
  if (turn.color && target && !turn.fromPhoto) colorBySlot[target] = turn.color;
  const action = resume?.action ?? (swapping ? turn.action : 'build');
  const style = /\bspor\b/.test(turn.text) ? 'spor' : resume?.style;
  const input = { action, anchor, previous, targets, swapSlot, style,
    constraints: { sizeBySlot, colorBySlot, budget, excludedColors: state.exclude, occasion: state.occasion, season: state.season } };
  const result = await recommend(input, data);
  const next = { kind: 'outfit', anchor, targets, budget, action, swapSlot, colors: colorBySlot, style };
  if (result.status === 'clarify') {
    state.pending = { ...next, slots: result.missingSlots ?? [] };
    state.sizes = sizeBySlot;
    return ask(result.question);
  }
  if (result.status === 'no_match') {
    if (result.sizeRetry) {
      const { slot, type, choices } = result.sizeRetry;
      state.pending = { ...next, slots: [slot], sizes: sizeBySlot };
      const unit = slot === 'footwear' ? 'numara' : 'beden';
      const keep = sizeSlots(targets).filter(s => s !== slot).map(s =>
        s === 'footwear' ? ` Ayakkabı numaranı ${sizeBySlot[s]} olarak tuttum.` : ` Diğer beden seçimini (${sizeBySlot[s]}) korudum.`).join('');
      return answer(`${sizeBySlot[slot]} ${unit} ${type.toLocaleLowerCase('tr')} bulamadım.${keep} Sana uyan bir seçenek varsa seçebilirsin.`, [], choices, 'no_match');
    }
    state.pending = { ...next, slots: expected, sizes: sizeBySlot };
    return answer(`Bu beden, renk ve fiyat koşullarıyla uygun ${swapping ? 'bir alternatif' : 'parça'} bulamadım.${previous ? ' Önceki kombin değişmedi.' : ''} Bedeni veya bütçeyi değiştirebilirsin.`, [], [], 'no_match');
  }
  if (result.status !== 'ok') throw new Error('Kombin doğrulanamadı');
  const response = summarise(result, previous, swapSlot, budget);
  state.sizes = sizeBySlot;
  state.result = result;
  state.pinned = result.anchor;
  state.outfitBudget = budget;
  state.pending = null;
  return response;
}
