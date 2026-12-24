import { aliasKey as norm } from './taxonomy/definitions.mjs';

const neutral = new Set(['siyah', 'beyaz', 'bej', 'krem', 'gri', 'lacivert', 'vizon', 'kirik beyaz', 'ten rengi']);
const metal = new Set(['altin', 'gumus', 'bronz', 'metalik', 'bakir']);
const occasionHints = {
  ofis: /klasik|duz|loafer|babet|sade/,
  davet: /klasik|loafer|oxford|topuklu|tasli|inci|parlak/,
  gunluk: /duz|spor|gunluk|babet/,
  spor: /spor|sneaker|kosu/,
};

// Soft preferences only, never a product attribute or a substitute for stock.
export function style(anchor, item, { preferred, occasion, profile, season }) {
  const color = norm(item.color);
  const accent = item.slot === 'jewelry' && metal.has(color);
  const palette = color === norm(anchor.color) ? 40 : neutral.has(color) || accent ? 32 : 16;
  const context = occasionHints[norm(occasion ?? '')];
  const occasionPoints = context instanceof RegExp && context.test(norm(item.name)) ? 30 : 0;
  const evidence = profile?.source === 'history' && Array.isArray(profile.colors) &&
    profile.colors.some(c => profile.support?.[c] >= 2 && norm(c) === color);
  const preference = preferred ? (norm(preferred) === color ? 20 : 0) : (evidence ? 20 : 0);
  const seasonal = item.season && [season ?? anchor.season, 'tum_sezon'].includes(item.season) ? 10 : 0;
  return palette + occasionPoints + preference + seasonal;
}

const byCode = (a, b) => a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
const byPrice = (a, b) => a.priceK - b.priceK || byCode(a, b);

export function shortlist(pool, anchor, options, compare) {
  const ranked = pool.map(item => {
    const similarity = compare?.(item.code) ?? null;
    const score = style(anchor, item, options);
    return { ...item, score, similarity };
  });
  // The closest replacement is meaningful only within the requested slot.
  ranked.sort((a, b) => (compare ? (b.similarity ?? -2) - (a.similarity ?? -2) : 0) ||
    b.score - a.score || byCode(a, b));
  if (ranked.length <= 12) return ranked;
  const cheapest = ranked.toSorted(byPrice).slice(0, 2);
  return [...new Set([...ranked.slice(0, 10), ...cheapest, ...ranked])].slice(0, 12);
}

export function pairs(shoes, necklaces, fits) {
  const result = [];
  for (const shoe of shoes) for (const necklace of necklaces) {
    if (shoe.code === necklace.code || !fits(shoe, necklace)) continue;
    result.push([shoe, necklace]);
  }
  const similarity = ([a, b]) => a.similarity ?? b.similarity ?? -2;
  const score = ([a, b]) => a.score + b.score;
  return result.sort((a, b) => similarity(b) - similarity(a) || score(b) - score(a) ||
    byCode(a[0], b[0]) || byCode(a[1], b[1]));
}
