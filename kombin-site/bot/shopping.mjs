import { norm } from './intent.mjs';
import { gecerliKod, stokluBedenler } from './llm.mjs';
import { productCard, productRequest, slotOf } from './engine/search.mjs';
import { understand, readSizes } from './shopping-turn.mjs';
import { answer, ask, buildOutfit, noStock, tl } from './shopping-outfit.mjs';

const start = () => ({ shown: [], sizes: {}, exclude: [], pending: null });
const adult = ['kadin', 'erkek', 'unisex'];
const welcome = () => answer('Ne arıyorsun? Bir ihtiyacını anlat, mağazadan bir ürün seç veya fotoğraf yükle.', [],
  ['Düğüne gideceğim', '750 TL altında erkek kazak arıyorum']);
const choose = () => ask('Hangi parçayı seçelim? Bir kartı işaretle, ürün sayfasını aç veya parçayı tarif et.');
const label = p => `${p.color} ${p.type.toLocaleLowerCase('tr')}`;

async function verify(refs, data) {
  const rows = await data.byCodes([...new Set(refs.map(r => r.code))], { fresh: true });
  return refs.map(r => productCard(rows.find(p => p.groupcode === r.code), r.size ?? null));
}

async function compare(state, ranks, data) {
  const refs = ranks.length ? ranks.map(i => state.shown[i]) : state.shown;
  if (new Set(refs).size < 2 || refs.some(r => !r)) return ask('Hangi iki ürünü karşılaştıralım? Örneğin “ilk ve ikinciyi karşılaştır”.');
  const cards = await verify(refs, data);
  if (cards.some(p => !p)) return noStock();
  const cheapest = cards.reduce((a, b) => a.priceK <= b.priceK ? a : b);
  const diff = Math.max(...cards.map(c => c.priceK)) - cheapest.priceK;
  return answer(diff ? `${label(cheapest)} en uygun seçenek: ${tl(cheapest.priceK)}. En pahalı seçenekle farkı ${tl(diff)}.`
    : `Fiyatları aynı: ${tl(cheapest.priceK)}.`, cards);
}

function remember(state, card, pin) {
  if (card.code !== state.selected?.code || card.owned) {
    state.result = null;
    state.outfitBudget = null;
    state.pinned = null;
  }
  state.pending = null;
  state.selected = card;
  if (pin) state.pinned = card;
  if (card.group !== 'unisex' || !state.group) state.group = card.group;
  if (card.size) state.sizes[slotOf(card.type)] = card.size;
}

async function options(state, filters, services, intro = '') {
  const result = await services.findProducts({ filters }, services.data);
  if (result.status === 'no_match' && filters.minK != null && filters.type && !filters.code) {
    // Quote a fresh example, not a catalog-wide maximum from a bounded search.
    const highest = await services.findProducts({ filters: { ...filters, minK: null, priceDesc: true } }, services.data);
    const first = highest.cards?.[0];
    if (first && first.priceK < filters.minK) {
      return answer(`Bu fiyatın üzerinde stokta ${filters.type.toLocaleLowerCase('tr')} bulamadım. Bulduğum en yüksek fiyat ${tl(first.priceK)}. Bu seçeneklere bakmak ister misin?`,
        [], ['En pahalıları göster'], 'no_match');
    }
  }
  if (!result.cards?.length) return answer(result.text, [], [], result.status);
  state.pending = null;
  state.selected = state.pinned ?? null;
  const cards = result.cards;
  return answer(intro + result.text + ' Beğendiğin ürünü seçebilir veya sırasını söyleyebilirsin.', cards,
    cards.length > 1 ? ['İlk ikisini karşılaştır'] : ['İlkini sabitle']);
}

async function search(state, turn, services, old) {
  const type = turn.parts[0]?.type ?? old?.type;
  const slot = slotOf(type);
  const sizes = readSizes(turn, slot ? [slot] : []);
  if (!sizes) return ask('Hangi bedeni arıyorsun?');
  Object.assign(state.sizes, sizes);
  const size = sizes[slot] ?? old?.size ?? state.sizes[slot];
  const group = state.group ?? (type === 'Takım Elbise' && state.occasion === 'davet' ? 'erkek' : null);
  const color = turn.color ?? (state.exclude.includes(old?.color) ? null : old?.color);
  const maxK = turn.priceDesc ? null : turn.maxK ?? old?.maxK ?? null;
  const minK = turn.maxK != null || turn.priceDesc ? turn.minK : old?.minK ?? null;
  const request = { type, group, size, color, minK, maxK, priceDesc: turn.priceDesc, exclude: state.exclude, groups: group ? undefined : adult };
  if (type === 'Takım Elbise' && !old && (!size || maxK == null)) {
    state.pending = { kind: 'search', ...request, slots: [slot], askBudget: maxK == null };
    const question = !size && maxK == null ? 'Bütçen ve bedenin nedir?' : !size ? 'Bedenin nedir?' : 'Bütçen nedir?';
    return ask(`${/damat/.test(turn.text) ? 'Damatlık yerine katalogdaki takım elbiselere bakabilirim. ' : ''}${question}`);
  }
  const raw = productRequest(turn.text, turn.parsed, {}, null);
  const detail = raw?.q?.replace(/\b(?:ama|sade|sik|dugun\w*|abartili|damatlik|yazlik|kislik|daha|baska|degil|isterim|yeni|secerim|begen\w*|da|de|benim|icin|bunun|olur|ek|sadece)\b/g, ' ').trim();
  const keywords = detail?.replace(/\b(?:pahali\w*|yuksek|dusuk|az|ustunde|ustu|uzeri\w*)\b/g, ' ').trim();
  request.q = old ? color ?? old.q : (keywords && type !== 'Takım Elbise' ? keywords : color) || null;
  if (!type && !request.q) return ask('Ne tür bir parça arıyorsun?', ['Gömlek', 'Pantolon', 'Elbise']);
  state.search = request;
  state.pending = { kind: 'search', ...request, slots: slot ? [slot] : [] };
  return options(state, request, services);
}

async function photoTurn(state, turn, image, services) {
  const owned = turn.owned || (turn.outfit && !turn.similar);
  const source = turn.parts.find(p => !owned || /\b(bende|benim|zaten|altina|ustune|bununla|dolabim)/.test(turn.text.slice(p.end)));
  let traits;
  const filters = { image, type: source?.type, group: state.group, exclude: state.exclude,
    describe: value => { traits = value; } };
  const rank = services.visualSearch ?? (await import('./engine/visual-search.mjs')).visualSearch;
  try {
    if (!owned) {
      const slot = slotOf(source?.type);
      filters.size = readSizes(turn, [slot ?? 'visual'])?.[slot ?? 'visual'];
      filters.maxK = turn.maxK;
      filters.color = turn.color;
      const result = await services.findProducts({ filters }, services.data, rank);
      if (traits) state.photo = traits;
      if (!result.cards?.length) return answer(result.text, [], [], result.status);
      state.pending = null;
      state.selected = null;
      return answer(result.text, result.cards, ['Fotoğraftaki bende var, kombinle']);
    }
    await rank({ ...filters, describeOnly: true });
  } catch (error) {
    return ask(error.code === 'BAD_IMAGE' ? 'Fotoğrafı okuyamadım. JPG, PNG veya WebP deneyebilir misin?' : 'Görseli inceleyemedim. Parçanın türünü ve rengini tarif edebilir misin?');
  }
  state.photo = traits;
  return wardrobe(state, turn, services);
}

async function wardrobe(state, turn, services) {
  if (!state.photo) return ask('Fotoğrafı yükler misin?');
  const anchor = { ...state.photo, group: turn.group ?? state.photo.group, owned: true };
  remember(state, anchor, true);
  const response = await buildOutfit(state, { ...turn, fromPhoto: true }, anchor, services);
  response.reply = `Fotoğraftaki parçayı ${label(anchor)} olarak yorumladım. Onu bütçeye katmıyorum. ${response.reply}`;
  return response;
}

async function reference(state, turn, context, services) {
  const { data } = services;
  const clicked = context.selected_code;
  let choice;
  if (turn.cart) {
    const lines = (context.cart ?? []).filter(l => gecerliKod(l?.code)).slice(0, 6);
    if (!lines.length) return ask('Sepetinde bir ürün göremedim. Mağazadan bir parça seçelim mi?');
    const cards = await verify(lines, data);
    if (cards.some(p => !p)) return noStock();
    choice = cards[turn.ranks[0] ?? (cards.length === 1 ? 0 : -1)];
    if (!choice) return answer('Sepetinden hangisini sabitleyelim?', cards, [], 'clarify');
  } else if (clicked || turn.ranks.length) {
    choice = clicked ? state.shown.find(c => c.code === clicked) : state.shown[turn.ranks[0]];
    if (!choice) return ask('Son gösterdiğim kartlar arasında bu seçim yok. Hangisini istiyorsun?');
  } else if (turn.code) choice = { code: turn.code };
  else if (context.product && (state.page !== context.product || /sayfadaki|baktigim/.test(turn.text) || !state.selected)) {
    choice = { code: context.product, size: context.product_size };
  } else if (state.selected) choice = state.selected;
  else {
    const matching = state.shown.filter(c => (!turn.color || norm(c.color) === turn.color) &&
      (!turn.parts.length || turn.outfit || turn.parts.some(p => p.type === c.type)));
    if (matching.length === 1) choice = matching[0];
  }
  if (!choice) return choose();
  if (choice.owned) return choice;
  const [card] = await verify([choice], data);
  return card ?? noStock();
}

async function related(state, turn, card, services) {
  if (card.owned) return ask('Görsel benzerlik için fotoğrafı tekrar yükle. Yalnızca tür ve renk tahminini saklıyorum.');
  if (turn.info && !turn.similar) {
    const [p] = await services.data.byCodes([card.code], { fresh: true });
    const fresh = productCard(p, card.size);
    if (!fresh) return noStock();
    return answer(`${fresh.name} · ${tl(fresh.priceK)}. Stoktaki bedenler: ${stokluBedenler(p).join(', ')}.`, [fresh], ['Benzerini bul', 'Bunu kombinle']);
  }
  const slot = slotOf(card.type);
  const size = readSizes(turn, [slot])?.[slot] ?? card.size ?? undefined;
  const cheaper = turn.action === 'cheaper';
  const maxK = cheaper ? Math.min(turn.maxK ?? Infinity, card.priceK - 1) : turn.maxK;
  const filters = { type: card.type, group: card.group, color: turn.color, size, maxK, exclude: state.exclude, code: card.code };
  return options(state, filters, services, cheaper ? `${tl(card.priceK)} altında baktım. ` : turn.color ? 'Aynı model garanti değil. ' : '');
}

async function route(state, message, context, image, services) {
  const turn = await understand(message, state, context, image ? async () => ({}) : services.resolve);
  if (turn.action === 'hello') return welcome();
  if (turn.question) return ask(turn.question);
  const { text, parts, ranks, group } = turn;
  if (/^(?:sifirla|bastan basla|yeni sohbet|tercihlerimi unut)[.!]?$/.test(text)) {
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, start());
    return welcome();
  }
  if (group && state.group && state.group !== group) Object.assign(state, { sizes: {}, pending: null, search: null });
  state.group = group ?? state.group;
  state.occasion = turn.occasion ?? state.occasion;
  state.season = turn.season ?? state.season;
  state.exclude = [...new Set([...state.exclude, ...turn.exclude])];
  if (turn.maxK < 0) return answer('Bu bütçenin altında ürün bulunmuyor.', [], [], 'no_match');
  if (image) return photoTurn(state, turn, image, services);
  if (turn.owned && state.photo) return wardrobe(state, turn, services);
  if (turn.compare) return compare(state, /ilk iki/.test(text) ? [0, 1] : ranks, services.data);
  const pending = state.pending;
  const refine = !parts.length || parts.every(p => pending?.slots?.includes(p.slot));
  const constraint = /\d|\b(?:xxs|xs|s|m|l|xl|xxl|beden\w*|numara\w*|butce\w*)\b/.test(text) || turn.priceDesc || turn.color || turn.exclude.length;
  const direct = turn.refers || turn.code || turn.cart || ranks.length || context.selected_code || turn.select;
  if (turn.outfit && !direct && !state.selected && !context.product && !parts.length && !state.shown.length) {
    return ask('Hangi parçayla başlayalım? Bir ürün bulup karttaki “Kombinle”ye dokun veya kendi parçanın fotoğrafını yükle.', ['Erkek kazak', 'Kadın tişört', 'Fotoğraf yükle']);
  }
  if (!direct && !turn.swap && !turn.similar && !turn.outfit && constraint && refine) {
    if (pending?.kind === 'outfit') return buildOutfit(state, turn, pending.anchor, services, pending);
    if (pending?.kind === 'search' || (!parts.length && state.search)) return search(state, turn, services, pending ?? state.search);
  }
  if (turn.swap && (turn.action === 'swap' || state.result && !direct)) return buildOutfit(state, turn, state.pinned, services);
  const alternative = turn.similar || turn.action === 'cheaper' || turn.info || (turn.color && !parts.length && (turn.refers || context.product) && !turn.outfit && !turn.select);
  if (direct || alternative || turn.outfit) {
    const card = await reference(state, turn, context, services);
    if (card.reply) {
      if (turn.outfit && !direct && parts.length && !state.selected && !context.product) return search(state, turn, services);
      return card;
    }
    remember(state, card, turn.pin || turn.outfit || turn.cart);
    state.page = context.product;
    if (alternative) {
      const response = await related(state, turn, card, services);
      state.selected = card;
      return response;
    }
    if (turn.outfit || (turn.pin && turn.maxK != null) || (turn.cart && !turn.select)) {
      const response = await buildOutfit(state, turn, card, services);
      if (response.status === 'clarify') response.reply = `${label(card)} sabit. ${response.reply}`;
      return response;
    }
    return answer(`${label(card)} ${turn.pin ? 'sabitlendi' : 'seçildi'}. Nasıl devam edelim?`, [], ['Bunu kombinle', 'Benzerini bul', 'Daha ucuzu var mı?']);
  }
  if (!parts.length && /dugun|davet|nisan|abartili|mezuniyet/.test(text)) {
    return ask('Nasıl bir görünüm istersin? Takım elbise, sade bir elbise ya da gömlek ve pantolonla başlayabiliriz.', ['Takım elbise', 'Sade elbise', 'Gömlek']);
  }
  if (parts.length || /ariyorum|goster|bul|istiyorum|oner/.test(text)) return search(state, turn, services);
  if (group) return ask('Hangi parçaya bakalım?', ['Gömlek', 'Kazak', 'Pantolon']);
  return ask('Aradığın parçayı ya da nerede giyeceğini anlatabilir misin?', ['Düğüne gideceğim', 'Erkek kazak arıyorum']);
}

// State is committed by the server only after the whole turn succeeds. Never
// retain raw messages, upload bytes, cart snapshots, model text or profile data.
export async function shoppingTurn(last, { message, context, image }, services) {
  const state = last ? structuredClone(last) : start();
  const response = await route(state, message, context, image, services);
  if (response.cards.length) state.shown = response.cards;
  return { state, response };
}
