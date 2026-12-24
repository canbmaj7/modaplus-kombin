import { existsSync } from 'node:fs';
import { recommend as stilist } from '../stilist/index.mjs';
// Oturum adımları (dolap, bütçe onayı, geri al, iki seçenek, ortam değişimi) stilistin seçeneklerini kullanır.
export * as stil from '../stilist/tur.mjs';
import { aliasKey as norm, pilot } from './taxonomy/definitions.mjs';
import { openKnowledge, openVision } from './knowledge.mjs';
import { shortlist, pairs } from './ranking.mjs';

const validCode = c => typeof c === 'string' && /^MP\d{1,15}$/.test(c);
const money = n => Number.isSafeInteger(n) && n >= 0;
const sum = (a, b) => {
  if (!money(a + b)) throw new Error('Geçersiz tutar.');
  return a + b;
};
const fail = (status, question = null) => ({ status, question, anchor: null, items: [], extraK: null, totalK: null, deltaK: null });
const ask = question => fail('clarify', question);
const noMatch = () => fail('no_match');
const targetNames = new Map(pilot.targets.flatMap(([slot, type]) => [[slot, slot], [norm(type), slot]]));

// A's chat input and the structured C contract converge here. No session state.
function request(input) {
  const action = input.action ?? input.intent ?? 'build';
  const swap = action === 'cheaper' || action === 'swap';
  if (!swap && action !== 'build') return ask('Yeni kombin mi, tek parça değişimi mi istiyorsun?');
  const previous = swap ? input.previous : null;
  const target = swap ? targetNames.get(norm(input.swapSlot ?? input.istek?.parca ?? '')) : null;
  if (swap && (!target || previous?.status !== 'ok' || !validCode(previous.anchor?.code) ||
      !Array.isArray(previous.items) || previous.items.length !== 2 || !money(previous.extraK) ||
      !pilot.targets.every(([slot]) => previous.items.some(i => i.slot === slot && validCode(i.code) && i.size && money(i.priceK))) ||
      previous.items[0].priceK + previous.items[1].priceK !== previous.extraK)) {
    return ask('Hangi kombindeki ayakkabıyı veya kolyeyi değiştirelim?');
  }
  const old = previous?.constraints ?? {};
  const c = input.constraints ?? {};
  const budget = c.budget ?? (input.budgetK != null ? { limitK: input.budgetK, scope: input.scope } : old.budget);
  if (budget && (!money(budget.limitK) || !['all', 'extra'].includes(budget.scope))) {
    return ask('Bütçen ek parçalar için mi, elbise dahil mi?');
  }
  const sizes = { ...old.sizeBySlot };
  if (previous) {
    sizes.anchor = previous.anchor.size ?? null;
    for (const item of previous.items) sizes[item.slot] = item.size;
  }
  Object.assign(sizes, c.sizeBySlot);
  if (input.beden != null && c.sizeBySlot?.footwear == null) sizes.footwear = input.beden;
  if (!/^\d{2}$/.test(sizes.footwear ?? '')) return ask('Ayakkabı numaran kaç?');
  sizes.footwear = String(sizes.footwear);
  sizes.jewelry ??= 'Standart';
  const excludedColors = [...new Set([...(old.excludedColors ?? []), ...(c.excludedColors ?? []), ...(input.exclude ?? [])].map(norm))];
  const colors = { ...old.colorBySlot, ...c.colorBySlot };
  const colorSlot = target ?? targetNames.get(norm(input.istek?.parca ?? ''));
  if (colorSlot && input.istek?.renk) colors[colorSlot] = input.istek.renk;
  if (Object.values(colors).some(color => excludedColors.includes(norm(color)))) return ask('İstediğin renk hariç tutulanlar arasında. Hangi rengi seçelim?');
  let code = input.anchor?.code ?? input.code ?? previous?.anchor.code;
  const query = input.anchor?.q ?? input.q;
  const fromCart = code === '@cart' || input.anchor?.source === 'cart';
  // A may flatten an explicit cart reference into a code. Do not lose its size.
  const lines = (input.cart ?? []).filter(i => validCode(i?.code) && (i.code === code || (fromCart && !validCode(code))));
  if (fromCart || (!swap && !input.anchor && lines.length)) {
    const chosen = lines.filter(i => !input.anchor?.size || i.size === input.anchor.size);
    if (chosen.length !== 1 || !chosen[0].size) return ask('Sepetteki hangi ürün ve bedeni sabitleyelim?');
    code = chosen[0].code;
    sizes.anchor = chosen[0].size;
  }
  if (!code && !query) code = input.context?.product;
  if ((!validCode(code) && (code != null || !query)) || (swap && code !== previous.anchor.code)) return ask('Hangi elbiseyi sabitleyelim?');
  if (input.anchor?.size != null) sizes.anchor = input.anchor.size;
  if (swap && ((sizes.anchor ?? null) !== (previous.anchor.size ?? null) || previous.items.some(i => i.slot !== target && sizes[i.slot] !== i.size))) {
    return ask('Sabit parçanın bedeni değişiyor. Yeni kombin oluşturalım mı?');
  }
  const constraints = { budget, sizeBySlot: sizes, excludedColors, colorBySlot: colors,
    occasion: c.occasion ?? input.istek?.ortam ?? old.occasion, season: c.season ?? old.season };
  return { action, code, query, previous, target, constraints, preferred: input.istek?.renk,
    profile: input.personalize === false || input.istek?.kime === 'hediye' ? null : input.profile };
}

// B prices are TRY numbers; fixture / normalized sources may instead supply priceK.
function candidate(p, slot, type, rules, knowledge) {
  if (!p) return null;
  if (!validCode(p.groupcode) || !Array.isArray(p.sizes) || !p.color || !p.product_type || !p.gender) throw new Error('Bozuk ürün.');
  if (p.product_type !== type || p.gender !== pilot.gender || p.in_stock === false) return null;
  const age = p.age_group ?? knowledge.age(p);
  if (age !== pilot.ageGroup) return null;
  const color = norm(p.color);
  if (rules.excludedColors.includes(color) || (rules.colorBySlot[slot] && norm(rules.colorBySlot[slot]) !== color)) return null;
  const size = rules.sizeBySlot[slot] ?? null;
  const variant = p.sizes.find(v => (size === null || v.size === size) && v.in_stock === true &&
    (v.stock_count === undefined || v.stock_count > 0));
  if (!variant) return null;
  const priceK = p.price === undefined ? p.priceK : typeof p.price === 'number' ? Math.round(p.price * 100) : null;
  if (!money(priceK) || (p.price !== undefined && priceK / 100 !== p.price) ||
      (p.currency !== undefined && p.currency !== 'TRY')) throw new Error('Bozuk fiyat.');
  return { slot, code: p.groupcode, name: p.name ?? type, color: p.color, priceK, size,
    image: p.image, season: p.season, in_stock: true,
    ...(size === null ? {} : { item_id: variant.item_id, stock_count: variant.stock_count }) };
}

function fits(req, anchor, shoe, necklace) {
  const extra = sum(shoe.priceK, necklace.priceK);
  const total = sum(anchor.priceK, extra);
  const { budget } = req.constraints;
  if (budget && (budget.scope === 'all' ? total : extra) > budget.limitK) return false;
  if (req.action !== 'cheaper') return true;
  const old = req.previous.items.find(i => i.slot === req.target);
  return extra < req.previous.extraK && (req.target === 'footwear' ? shoe : necklace).priceK < old.priceK;
}

async function run(req, data, knowledge, vision) {
  const { constraints: rules, previous, target } = req;
  const { targets } = knowledge;
  const groups = [pilot.gender];
  let code = req.code;
  if (!code) {
    const hits = await data.search({ q: req.query, types: [pilot.anchor], groups });
    if (!hits.length) return noMatch();
    if (hits.length !== 1) return ask('Birden fazla elbise buldum. Ürün kodu hangisi?');
    code = hits[0].groupcode;
  }
  const retained = previous?.items.find(i => i.slot !== target);
  const replaced = previous?.items.find(i => i.slot === target);
  const locked = retained ? [code, retained.code] : [code];
  const initial = await data.byCodes(locked);
  const base = initial.find(p => p.groupcode === code);
  if (base && (base.product_type !== pilot.anchor || base.gender !== pilot.gender)) return ask('Kadın koleksiyonundan bir elbise seçebilir misin?');
  const anchor = candidate(base, 'anchor', pilot.anchor, rules, knowledge);
  if (!anchor) return noMatch();
  const excluded = [...locked, ...(replaced ? [replaced.code] : [])];
  const pools = await Promise.all(targets.map(async ([slot, type]) => {
    if (slot === retained?.slot) {
      const item = candidate(initial.find(p => p.groupcode === retained.code), slot, type, rules, knowledge);
      return item ? [item] : [];
    }
    const rows = await data.search({ types: [type], groups, size: rules.sizeBySlot[slot],
      maxK: rules.budget?.limitK ?? null, exclude: excluded });
    const pool = new Map();
    for (const p of rows) {
      if (excluded.includes(p.groupcode)) continue;
      const item = candidate(p, slot, type, rules, knowledge);
      if (item) pool.set(item.code, item);
    }
    return [...pool.values()];
  }));
  if (pools.some(pool => !pool.length)) return noMatch();
  // Reject anything that cannot fit even with the cheapest eligible partner before scoring.
  const minima = pools.map(pool => pool.reduce((a, b) => a.priceK <= b.priceK ? a : b));
  const lists = pools.map((pool, n) => {
    const eligible = pool.filter(item => n ? fits(req, anchor, minima[0], item) : fits(req, anchor, item, minima[1]));
    const compare = targets[n][0] === target ? vision?.compareTo(replaced.code) : null;
    return shortlist(eligible, anchor, { ...rules, profile: req.profile, preferred: req.preferred }, compare);
  });
  const ranked = pairs(...lists, (a, b) => fits(req, anchor, a, b));
  if (!ranked.length) return noMatch();
  // One bounded, cache-bypassing read covers every possible fallback (max 25 codes).
  const codes = [...new Set([code, ...ranked.flat().map(i => i.code)])];
  const fresh = new Map();
  for (const row of await data.byCodes(codes, { fresh: true })) {
    if (fresh.has(row.groupcode) || !codes.includes(row.groupcode)) throw new Error('Tutarsız katalog yanıtı.');
    fresh.set(row.groupcode, row);
  }
  const checked = candidate(fresh.get(code), 'anchor', pilot.anchor, rules, knowledge);
  if (!checked) return noMatch();
  for (const pair of ranked) {
    const items = pair.map((item, n) => {
      const current = candidate(fresh.get(item.code), ...targets[n], rules, knowledge);
      if (current && item.similarity != null) current.similarity = item.similarity;
      return current;
    });
    if (!items.every(Boolean) || !fits(req, checked, ...items)) continue;
    const extraK = sum(items[0].priceK, items[1].priceK);
    return { status: 'ok', anchor: checked, items, extraK, totalK: sum(checked.priceK, extraK),
      deltaK: previous ? extraK - previous.extraK : null, question: null, constraints: rules };
  }
  return noMatch();
}

export function createRecommender({ knowledge, vision } = {}) {
  return async function recommend(input, data) {
    try {
      const req = request(input);
      if (req.status) return req;
      knowledge ??= openKnowledge();
      if (req.target && vision === undefined) vision = openVision();
      return await run(req, data, knowledge, vision);
    } catch { return fail('error'); }
  };
}

export const recommend = createRecommender();

// Pilot sonucunu oturum adımlarının (geri al, gerekçe) okuduğu biçimle tamamlar.
function gorunumlu(result, input) {
  if (result.status !== 'ok') return result;
  const tip = new Map(pilot.targets);
  const parca = ({ code, color, priceK, size, slot }) => ({ code, type: tip.get(slot) ?? pilot.anchor, color, priceK, ...(size && { size }) });
  return { ...result, gorunum: { status: 'within', existing: [parca(result.anchor)], missing: result.items.map(parca),
    extraK: result.extraK, totalK: result.totalK, scope: input.scope } };
}

// Elbise pilotu ve genel stilist aynı sohbeti paylaşır. Başarısız öneriyi
// başka bir motorda yeniden deneyerek kullanıcının kısıtlarını gevşetme.
export function createStoreRecommender({ local = false } = {}) {
  const pilotReady = ['taxonomy/taxonomy.sqlite', 'ontology/ontology.sqlite']
    .every(path => existsSync(new URL(path, import.meta.url)));
  const options = local ? { sec: async () => null } : {};
  return async (input, data) => {
    if (!input.code) return { status: 'clarify', question: 'Hangi parçayı sabit tutalım? Bir ürün açabilir veya kodunu yazabilirsin.' };
    // Pilot dolabı ve stilistin kurduğu önceki kombini tanımaz; onlarda stilist sürdürür.
    if (pilotReady && !input.owned?.length && (!input.previous || input.previous.constraints)) {
      const [anchor] = await data.byCodes([input.code]);
      if (anchor?.product_type === pilot.anchor && anchor.gender === pilot.gender) return gorunumlu(await recommend(input, data), input);
    }
    return stilist(input, data, options);
  };
}
