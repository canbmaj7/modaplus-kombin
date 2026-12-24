import { aliasKey as norm, slots, lexicalAliases } from './taxonomy/definitions.mjs';

// Longest match first: 'kot pantolon' is Jean, not Pantolon.
const names = [
  ...slots.flatMap(([, , types]) => types.map(type => [type, type])), ...lexicalAliases,
  ['Takım Elbise', 'damatlık'], ['Takım Elbise', 'takım'], ['Ayakkabı', 'sneaker'],
  ['Tişört', 't shirt'], ['Mont & Palto', 'mont'], ['Mont & Palto', 'palto'], ['Mont & Palto', 'kaban'],
  ['Sandalet & Terlik', 'sandalet'], ['Sandalet & Terlik', 'terlik'], ['Güneş Gözlüğü', 'gözlük'],
  ['Şal & Fular', 'şal'], ['Şal & Fular', 'fular'],
].sort((a, b) => b[1].length - a[1].length).map(([type, name]) =>
  [type, new RegExp(`\\b${norm(name)}(?:ler|lar|leri|lari|u|i|yi|yu|a|e|ya|ye|im|um|la|le|yla|yle|nin|nun|in|un)?\\b`)]);

// Keep mention order, ignoring shorter aliases contained in an already matched type.
export const slotOf = type => slots.find(([, , types]) => types.includes(type))?.[0];
export function mentions(text) {
  const found = [];
  for (const [type, pattern] of names) {
    const hit = pattern.exec(text);
    if (!hit || found.some(m => m.type === type || (m.start <= hit.index && hit.index < m.end))) continue;
    found.push({ type, slot: slotOf(type), start: hit.index, end: hit.index + hit[0].length });
  }
  return found.sort((a, b) => a.start - b.start);
}
const groupNames = { bayan: 'kadin', bay: 'erkek' };
const filler = /\b(?:ben|bana|bir|bi|icin|ve|olan|olabilir|olsun|renkli|renkte|renk|gibi|ariyorum|arayisindayim|bakiyorum|istiyorum|lazim|goster\w*|bul\w*|oner\w*|misin\w*|var|mi|mu|lutfen|tane|uygun|en|fazla|maksimum|max|alti\w*|gecmesin|kadar|butce\w*|beden\w*|numara\w*|kendime|model\w*|urun\w*|secenek\w*|fiyat\w*|ucuz|gunluk|rahat|biraz|giymek|hediye|ofis\w*|davet\w*)\b/g;
const currency = /\d[\d.,]*\s*(?:tl\b|₺|lira)/g;
const validCode = s => /^MP\d{1,15}$/.test(s);
const clarify = text => ({ status: 'clarify', text });

// Null delegates to the outfit flow. Never turn a swap into an unrelated search.
export function productRequest(message, intent, context, image) {
  let text = norm(message.replace(/\[\[[\s\S]*?(?:\]\]|$)/g, ' '));
  const similar = !!image || /\b(?:benzer\w*|muadil\w*|alternatif\w*|aynisi\w*)\b/.test(text);
  if (!similar && (intent.action !== 'build' || /\b(?:kombin\w*|tamamla\w*|sepet\w*|birlikte|yanina|uyumlu|ek butce)\b/.test(text))) return null;
  const info = intent.code ?? context.product;
  if (!similar && info && /hakkinda bilgi|stokta mi|bedenleri|fiyati ne/.test(text)) return { info };
  const named = names.find(([, pattern]) => pattern.test(text));
  const explicit = /\b(?:ariyorum|istiyorum|bakiyorum|oner\w*|goster\w*|bul\w*|var mi)\b/.test(text);
  if (!similar && (intent.code || (!named && !explicit) || (context.product && !explicit && /ayakkabi|kolye/.test(text)))) return null;
  if (similar && !image && !intent.code && !context.product) return clarify('Hangi ürüne benzesin? Ürün kodunu yaz, ürün sayfasını aç veya bir fotoğraf yapıştır.');
  if (/\b(?:uzeri\w*|ustunde|en az|arasinda)\b/.test(text)) return clarify('Üst fiyat sınırını TL olarak yazabilir misin?');
  const type = named?.[0];
  if (named) text = text.replace(named[1], ' ');
  const groupWord = text.match(/\b(kadin|erkek|cocuk|unisex|bayan|bay)\b/)?.[1];
  const group = groupNames[groupWord] ?? groupWord;
  text = text.replace(currency, ' ').replace(/\b(?:kadin|erkek|cocuk|unisex|bayan|bay|mp\d+)\b/g, ' ');
  const size = intent.beden ?? text.match(/\b(xxs|xs|s|m|l|xl|xxl|\d{2})\b/)?.[1].toUpperCase();
  if (size) text = text.replace(new RegExp(`\\b${norm(size)}\\b`), ' ');
  const exclude = intent.exclude.map(norm);
  for (const color of exclude) text = text.replace(new RegExp(`\\b${color}\\s+(olmasin|haric|istemiyorum|disinda)\\b`), ' ');
  const color = intent.istek.renk ? norm(intent.istek.renk) : undefined;
  const q = text.replace(filler, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  if (!similar && !type && !q) return clarify('Hangi tür ürünü arıyorsun? Örneğin “M beden siyah tişört” yazabilirsin.');
  if (q.length > 200) return clarify('Ürün türünü ve özelliklerini biraz daha kısa yazabilir misin?');
  const strict = /(?:tl|₺|lira)\s+(?:alti\w*|dan az|den az)/.test(norm(message));
  const maxK = intent.budgetK == null ? null : intent.budgetK - Number(strict);
  return { type, group, size, color, exclude, maxK, q: q || null, image,
    code: similar && !image ? intent.code ?? context.product : undefined };
}

function eligible(p, r) {
  return validCode(p.groupcode) && p.in_stock === true && (!r.type || p.product_type === r.type) &&
    (!r.group || p.gender === r.group) && (!r.color || norm(p.color) === r.color) && !r.exclude.includes(norm(p.color)) &&
    Number.isFinite(p.price) && p.price >= 0 && (r.maxK == null || Math.round(p.price * 100) <= r.maxK) &&
    (r.minK == null || Math.round(p.price * 100) >= r.minK) &&
    p.sizes.some(v => v.in_stock === true && (!r.size || v.size === r.size) && (v.stock_count == null || v.stock_count > 0));
}

export function productCard(p, size = null) {
  if (!p || !eligible(p, { size, exclude: [] }) || (p.currency && p.currency !== 'TRY') ||
      !Number.isSafeInteger(Math.round(p.price * 100)) || Math.round(p.price * 100) / 100 !== p.price) return null;
  return { code: p.groupcode, name: p.name ?? p.product_type, type: p.product_type, group: p.gender,
    color: p.color, size, priceK: Math.round(p.price * 100), role: 'option' };
}

// A structured filter comes from the dialogue planner, never directly from HTTP.
export async function findProducts({ message, intent, context, image, filters }, data, rank) {
  const r = filters ?? productRequest(message, intent, context, image);
  if (!r || r.status) return r;
  const visual = !!(r.image || r.code);
  const none = { status: 'no_match', text: 'Bu koşullarda stokta ürün bulamadım. Bedeni, rengi veya bütçeyi değiştirebilirsin.' };
  if (r.info) {
    const [p] = await data.byCodes([r.info], { fresh: true });
    if (!p || p.groupcode !== r.info || !validCode(p.groupcode) || !p.in_stock) return none;
    const sizes = p.sizes.filter(v => v.in_stock && (v.stock_count == null || v.stock_count > 0) && /^[\p{L}\d /.-]{1,24}$/u.test(v.size));
    if (!sizes.length) return none;
    const price = p.price.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return { status: 'ok', text: `${p.groupcode} · ${price} TL. Stoktaki bedenler: ${sizes.map(v => v.size).join(', ')}. “Benzerini bul” diyebilirsin.` };
  }
  if (r.maxK != null && r.maxK < 0) return none;
  let codes;
  if (visual) {
    try {
      rank ??= (await import('./visual-search.mjs')).visualSearch;
      codes = await rank(r);
    } catch (error) {
      if (error.code === 'BAD_IMAGE') return clarify('Fotoğrafı okuyamadım. Tek bir JPG, PNG veya WebP dosyası deneyebilirsin.');
      return { status: 'error', text: 'Görsel arama şu anda kullanılamıyor. Ürünü tarif ederek de arayabilirsin.' };
    }
  } else {
    const rows = await data.search({ q: r.q, types: r.type ? [r.type] : [], groups: r.group ? [r.group] : r.groups ?? [],
      size: r.size, minK: r.minK, maxK: r.maxK, priceDesc: r.priceDesc });
    codes = rows.filter(p => eligible(p, r) && !r.skip?.includes(p.groupcode)).map(p => p.groupcode);
  }
  codes = [...new Set(codes)].filter(code => validCode(code) && code !== r.code).slice(0, 40);
  if (!codes.length) return none;
  const fresh = new Map((await data.byCodes(codes, { fresh: true })).map(p => [p.groupcode, p]));
  const cards = codes.filter(code => fresh.has(code) && eligible(fresh.get(code), r) &&
      (!r.groups || r.groups.includes(fresh.get(code).gender)) && !r.skip?.includes(code))
    .map(code => productCard(fresh.get(code), r.size)).filter(Boolean).slice(0, 4);
  if (!cards.length) return none;
  const title = visual ? 'Görsel olarak benzer' : 'Aramana uygun';
  const summary = `${title} ${cards.length} ürün buldum${r.size ? ` (${r.size} beden stokta)` : ''}`;
  // Old widgets discover cards from the text; the shopping client never sees those codes in prose.
  return { status: 'ok', cards, text: filters ? `${summary}.` : `${summary}: ${cards.map(c => c.code).join(', ')}.` };
}
