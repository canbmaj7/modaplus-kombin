import { existsSync } from 'node:fs';
import { recommend as stilist } from '../stilist/index.mjs';
// Oturum adımları (dolap, bütçe onayı, geri al, iki seçenek, ortam değişimi) stilistin seçeneklerini kullanır.
export * as stil from '../stilist/tur.mjs';
import { aliasKey as norm, pilot } from './taxonomy/definitions.mjs';
import { openKnowledge, openVision } from './knowledge.mjs';
import { shortlist, pairs } from './ranking.mjs';
import { outfitTypes, productSlot, targetSlot, sizeQuestion } from './outfit-policy.mjs';
export { outfitTypes, sizeSlots } from './outfit-policy.mjs';

const validCode = c => typeof c === 'string' && /^MP\d{1,15}$/.test(c);
const validGroup = group => ['kadin', 'erkek', 'unisex', 'cocuk'].includes(group);
const money = n => Number.isSafeInteger(n) && n >= 0;
const sum = (a, b) => {
  if (!money(a + b)) throw new Error('Geçersiz tutar.');
  return a + b;
};
const cost = items => items.reduce((total, item) => sum(total, item.priceK), 0);
const fail = (status, question = null) => ({ status, question, anchor: null, items: [], extraK: null, totalK: null, deltaK: null });
const ask = question => fail('clarify', question);
const noMatch = () => fail('no_match');

function canSwap(previous, target) {
  const { anchor, items, extraK } = previous ?? {};
  return previous?.status === 'ok' && target && (anchor?.owned || validCode(anchor?.code)) &&
    Array.isArray(items) && [1, 2].includes(items.length) && items.some(i => i.slot === target) &&
    items.every(i => productSlot(i.type) === i.slot && validCode(i.code) && i.size && money(i.priceK)) &&
    new Set([anchor.code, ...items.map(i => i.code)]).size === items.length + 1 && cost(items) === extraK;
}

// A's chat input and the structured C contract converge here. No session state.
function request(input) {
  const action = input.action ?? input.intent ?? 'build';
  const swap = action === 'cheaper' || action === 'swap';
  if (!swap && action !== 'build') return ask('Yeni kombin mi, tek parça değişimi mi istiyorsun?');
  const previous = swap ? input.previous : null;
  const target = swap ? targetSlot(input.swapSlot ?? input.istek?.parca) : null;
  if (swap && !canSwap(previous, target)) return ask('Kombindeki hangi parçayı değiştirelim?');
  const old = previous?.constraints ?? {};
  const c = input.constraints ?? {};
  const budget = c.budget ?? (input.budgetK != null ? { limitK: input.budgetK, scope: input.scope } : old.budget);
  if (budget && (!money(budget.limitK) || !['all', 'extra'].includes(budget.scope))) {
    return ask('Bütçen ek parçalar için mi, sabit parça dahil mi?');
  }
  const sizes = { ...old.sizeBySlot };
  if (previous) {
    for (const item of previous.items) sizes[item.slot] = item.size;
  }
  Object.assign(sizes, c.sizeBySlot);
  if (input.beden != null && c.sizeBySlot?.footwear == null) sizes.footwear = input.beden;
  const excludedColors = [...new Set([...(old.excludedColors ?? []), ...(c.excludedColors ?? []), ...(input.exclude ?? [])].map(norm))];
  const colors = { ...old.colorBySlot, ...c.colorBySlot };
  const colorSlot = target ?? targetSlot(input.istek?.parca);
  if (colorSlot && input.istek?.renk) colors[colorSlot] = input.istek.renk;
  if (Object.values(colors).some(color => color && excludedColors.includes(norm(color)))) return ask('İstediğin renk hariç tutulanlar arasında. Hangi rengi seçelim?');

  const ref = input.anchor ?? previous?.anchor;
  const owned = ref?.owned === true ? ref : null;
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
  if (owned) {
    if (code || !productSlot(owned.type) || !owned.color || !validGroup(owned.group)) {
      return ask('Elindeki parça ne renk ve hangi türde? Hangi koleksiyondan bakalım?');
    }
  } else {
    if (!code && !query) code = input.context?.product;
    if (!validCode(code) && (code != null || !query)) return ask('Hangi parçayı sabitleyelim? Bir ürün seçebilir veya fotoğraf yükleyebilirsin.');
    if (input.anchor?.size != null) sizes.anchor = input.anchor.size;
  }
  if (swap && (code !== previous.anchor.code || !!owned !== !!previous.anchor.owned ||
      (owned && ['type', 'color', 'group'].some(key => owned[key] !== previous.anchor[key])) ||
      (sizes.anchor ?? null) !== (previous.anchor.size ?? null) || previous.items.some(i => i.slot !== target && sizes[i.slot] !== i.size))) {
    return ask('Sabit parça veya bedeni değişiyor. Yeni kombin oluşturalım mı?');
  }
  const constraints = { budget, sizeBySlot: sizes, excludedColors, colorBySlot: colors,
    occasion: c.occasion ?? input.istek?.ortam ?? old.occasion, season: c.season ?? old.season,
    group: c.group ?? old.group, sportShoes: old.sportShoes || (input.style === 'spor' && (!swap || target === 'footwear')) };
  return { action, code, owned, query, previous, target, constraints, preferred: input.istek?.renk,
    types: previous?.items.map(i => i.type) ?? input.targets,
    profile: input.personalize === false || input.istek?.kime === 'hediye' ? null : input.profile };
}

// B prices are TRY numbers; fixture / normalized sources may instead supply priceK.
function candidate(p, slot, type, group, rules, knowledge) {
  if (!p) return null;
  if (!validCode(p.groupcode) || !Array.isArray(p.sizes) || !p.color || !p.product_type || !p.gender) throw new Error('Bozuk ürün.');
  if (p.product_type !== type || p.gender !== group || p.in_stock === false || p.stock_count === 0) return null;
  const age = p.age_group ?? knowledge.age(p);
  if (age !== (group === 'cocuk' ? 'cocuk' : 'yetiskin')) return null;
  const color = norm(p.color);
  if (rules.excludedColors.includes(color) || (rules.colorBySlot[slot] && norm(rules.colorBySlot[slot]) !== color)) return null;
  if (slot === 'footwear' && rules.sportShoes && !/\b(spor|sneaker\w*|kosu|running|antrenman)\b/.test(norm(p.name ?? ''))) return null;
  const size = rules.sizeBySlot[slot] ?? null;
  const variant = p.sizes.find(v => (size === null || v.size === size) && v.in_stock === true &&
    (v.stock_count === undefined || v.stock_count > 0));
  if (!variant) return null;
  const priceK = p.price === undefined ? p.priceK : typeof p.price === 'number' ? Math.round(p.price * 100) : null;
  if (!money(priceK) || (p.price !== undefined && priceK / 100 !== p.price) ||
      (p.currency !== undefined && p.currency !== 'TRY')) throw new Error('Bozuk fiyat.');
  return { slot, type, group, code: p.groupcode, name: p.name ?? type, color: p.color, priceK, size,
    image: p.image, season: p.season, in_stock: true,
    ...(size === null ? {} : { item_id: variant.item_id, stock_count: variant.stock_count }) };
}

function fits(req, anchor, items) {
  const extra = cost(items);
  const total = sum(anchor.priceK, extra);
  const { budget } = req.constraints;
  if (budget && (budget.scope === 'all' ? total : extra) > budget.limitK) return false;
  if (req.action !== 'cheaper') return true;
  const old = req.previous.items.find(i => i.slot === req.target);
  return extra < req.previous.extraK && items.find(i => i.slot === req.target).priceK < old.priceK;
}

function targetPlan(req, anchor, knowledge) {
  const { constraints: rules } = req;
  const group = anchor.group === 'unisex' && ['erkek', 'kadin'].includes(rules.group) ? rules.group : anchor.group;
  if (rules.group && rules.group !== group) return ask('Sabit parçayla aynı koleksiyondan devam edelim mi?');
  const pilotScope = anchor.type === pilot.anchor && group === pilot.gender;
  const types = req.types ?? (pilotScope ? knowledge.targets.map(([, type]) => type) : outfitTypes(anchor.type, group, rules.occasion, rules.season));
  if (!Array.isArray(types) || ![1, 2].includes(types.length) || !types.every(productSlot)) return ask('Hangi bir veya iki parçayı ekleyelim?');
  const targets = types.map(type => [productSlot(type), type]);
  if (new Set([productSlot(anchor.type), ...targets.map(([slot]) => slot)]).size !== targets.length + 1) {
    return ask('Aynı türden iki parça yerine hangi tamamlayıcıyı seçelim?');
  }
  const missing = sizeQuestion(targets, rules.sizeBySlot, group);
  if (missing) return { ...ask(missing.question), missingSlots: missing.missingSlots };
  return { targets, group };
}

async function run(req, data, knowledge, vision) {
  const { constraints: rules, previous, target, owned } = req;
  let code = req.code;
  if (!owned && !code) {
    const hits = await data.search({ q: req.query, groups: rules.group ? [rules.group] : [] });
    if (!hits.length) return noMatch();
    if (hits.length !== 1) return ask('Birden fazla ürün buldum. Hangisini sabitleyelim?');
    code = hits[0].groupcode;
  }
  const retained = previous?.items.find(i => i.slot !== target);
  const replaced = previous?.items.find(i => i.slot === target);
  const locked = [code, retained?.code].filter(Boolean);
  const initial = locked.length ? await data.byCodes(locked) : [];
  const base = initial.find(p => p.groupcode === code);
  // A wardrobe reference is not a SKU. Never look it up, charge for it, or copy upload data to the result.
  const anchor = owned ? { slot: 'anchor', owned: true, type: owned.type, group: owned.group,
    color: owned.color, name: owned.name ?? owned.type, priceK: 0, size: null }
    : candidate(base, 'anchor', previous?.anchor.type ?? base?.product_type, previous?.anchor.group ?? base?.gender, rules, knowledge);
  if (!anchor || !validGroup(anchor.group) || !productSlot(anchor.type)) return noMatch();
  const plan = targetPlan(req, anchor, knowledge);
  if (plan.status) return plan;
  const { targets, group } = plan;
  const excluded = [...locked, ...(replaced ? [replaced.code] : [])];
  const pools = await Promise.all(targets.map(async ([slot, type]) => {
    if (slot === retained?.slot) {
      const item = candidate(initial.find(p => p.groupcode === retained.code), slot, type, group, rules, knowledge);
      return item ? [item] : [];
    }
    const q = slot === 'footwear' && rules.sportShoes ? 'spor' : rules.colorBySlot[slot] ?? null;
    const rows = await data.search({ q, types: [type], groups: [group], size: rules.sizeBySlot[slot],
      maxK: rules.budget?.limitK ?? null, exclude: excluded });
    const pool = new Map();
    for (const p of rows) {
      if (excluded.includes(p.groupcode)) continue;
      const item = candidate(p, slot, type, group, rules, knowledge);
      if (item) pool.set(item.code, item);
    }
    return [...pool.values()];
  }));
  const empty = pools.findIndex(pool => !pool.length);
  if (empty !== -1) {
    const [slot, type] = targets[empty];
    const other = pools[1 - empty];
    // Only suggest a correction when one numeric size is blocking a new outfit.
    // Never change a requested size or relax a swap lock to produce an offer.
    if (previous || other?.length === 0 || !/^\d{2}$/.test(rules.sizeBySlot[slot])) return noMatch();
    const partner = other?.reduce((a, b) => a.priceK <= b.priceK ? a : b);
    const rows = await data.search({ types: [type], groups: [group], maxK: rules.budget?.limitK ?? null, exclude: excluded });
    const codes = rows.filter(p => !excluded.includes(p.groupcode)).slice(0, 20).map(p => p.groupcode);
    if (!codes.length) return noMatch();
    const choices = new Set();
    const anySize = { ...rules, sizeBySlot: { ...rules.sizeBySlot, [slot]: null } };
    for (const p of await data.byCodes(codes, { fresh: true })) {
      if (!codes.includes(p.groupcode)) continue;
      const item = candidate(p, slot, type, group, anySize, knowledge);
      if (!item || !fits(req, anchor, partner ? [item, partner] : [item])) continue;
      for (const v of p.sizes) {
        if (/^\d{2}$/.test(v.size) && v.in_stock === true && (v.stock_count === undefined || v.stock_count > 0)) choices.add(v.size);
      }
    }
    if (!choices.size || choices.has(rules.sizeBySlot[slot])) return noMatch();
    return { ...noMatch(), sizeRetry: { slot, type, choices: [...choices].sort() } };
  }
  // Reject anything that cannot fit even with the cheapest eligible partner before scoring.
  const minima = pools.map(pool => pool.reduce((a, b) => a.priceK <= b.priceK ? a : b));
  const lists = pools.map((pool, n) => {
    const eligible = pool.filter(item => fits(req, anchor, minima.with(n, item)));
    const compare = targets[n][0] === target ? vision?.compareTo(replaced.code) : null;
    return shortlist(eligible, anchor, { ...rules, profile: req.profile, preferred: req.preferred }, compare);
  });
  const ranked = lists.length === 1 ? lists[0].map(item => [item]) : pairs(...lists, (a, b) => fits(req, anchor, [a, b]));
  if (!ranked.length) return noMatch();
  // One bounded, cache-bypassing read covers every possible fallback (max 25 codes).
  const codes = [...new Set([...locked, ...ranked.flat().map(i => i.code)])];
  const fresh = new Map();
  for (const row of await data.byCodes(codes, { fresh: true })) {
    if (fresh.has(row.groupcode) || !codes.includes(row.groupcode)) throw new Error('Tutarsız katalog yanıtı.');
    fresh.set(row.groupcode, row);
  }
  const checked = owned ? anchor : candidate(fresh.get(code), 'anchor', anchor.type, anchor.group, rules, knowledge);
  if (!checked) return noMatch();
  for (const set of ranked) {
    const items = set.map((item, n) => {
      const current = candidate(fresh.get(item.code), ...targets[n], group, rules, knowledge);
      if (current && item.similarity != null) current.similarity = item.similarity;
      return current;
    });
    if (!items.every(Boolean) || !fits(req, checked, items)) continue;
    const extraK = cost(items);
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
