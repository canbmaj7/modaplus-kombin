import { niyetCoz, norm } from './intent.mjs';
import { mentions } from './engine/search.mjs';

const ordinals = ['birinci|ilk', 'ikinci', 'ucuncu', 'dorduncu', 'besinci', 'altinci'];
const amount = /\d[\d.,]*\s*(?:tl\b|₺|lira)/g;
const sizeWord = /\b(?:\d{1,2}-\d{1,2}\s+yas|xxs|xs|s|m|l|xl|xxl|\d{2})\b/g;
const audiences = { bayan: 'kadin', bay: 'erkek', kadin: 'kadin', erkek: 'erkek', unisex: 'unisex', cocuk: 'cocuk' };
const visual = /\b(?:benzer\w*|muadil\w*|alternatif\w*|aynisi\w*)\b/;
const ownership = /\b(?:bende|benim|dolabim\w*|gardirobum\w*|sahibim|elimde|kendi\w* parcam)\b/;
const complete = /\b(?:kombin\w*|tamamla\w*|altina|ustune|uzerine|yanina|uyumlu|ne gider|ne giy\w*|kalan parca\w*|ek butce|eslestir\w*)\b/;
const reference = /\b(?:bu|bunu|bunun|buna|bununla|bunda|onu|ona|onun|onunla|baktigim|sectigim|sabitledigim|sayfadaki)\b/;

// A bare size only has meaning relative to the question actually asked. Monetary
// amounts and ordinals are masked before matching; named slots beat position.
export function readSizes(turn, expected = []) {
  const masked = turn.text.replace(amount, s => ' '.repeat(s.length));
  const result = {}, free = [];
  for (const hit of masked.matchAll(sizeWord)) {
    const value = hit[0].endsWith('yas') ? hit[0].replace('yas', 'Yaş') : hit[0].toUpperCase();
    const before = masked.slice(0, hit.index), after = masked.slice(hit.index + hit[0].length);
    const prev = turn.parts.findLast(p => p.end <= hit.index && /^\s*(?:(?:beden\w*|numara\w*)\s*)?[:=]?\s*$/.test(before.slice(p.end)));
    const next = turn.parts.find(p => p.start > hit.index && /^\s*(?:(?:beden\w*|numara\w*)\s*)?$/.test(masked.slice(hit.index + hit[0].length, p.start)));
    const slot = /^(?:\s*numara)/.test(after) || /numaram\s*$/.test(before) ? 'footwear' : prev?.slot ?? next?.slot;
    if (slot) result[slot] = value;
    else free.push(value);
  }
  const remaining = expected.filter(s => !result[s]);
  if (free.length > remaining.length && remaining.length) return null;
  free.forEach((value, i) => { if (remaining[i]) result[remaining[i]] = value; });
  return result;
}

export async function understand(message, state, context, resolve) {
  const raw = message.replace(/\[\[[\s\S]*?(?:\]\]|$)/g, ' ').trim()
    .replace(/(\d)\s*(tl|₺|lira)\s*['’]?(?:den|dan)\s+(?=pahalı|pahali|fazla|yüksek|yuksek|ucuz|az|düşük|dusuk)/giu, '$1 $2 ');
  let text = norm(raw).replace(/\s+/g, ' ').replace(/\bkazag(?=i|a)/g, 'kazak').replace(/\btisortum\b/g, 'tisort');
  const parts = mentions(text);
  const ranks = [...text.replace(amount, '').matchAll(new RegExp(`\\b(${ordinals.join('|')}|[1-6](?=\\.(?!\\d)|['’]?(?:inci|nci|uncu)))\\w*`, 'g'))]
    .map(m => /^\d/.test(m[1]) ? Number(m[1]) - 1 : ordinals.findIndex(o => new RegExp(`^(${o})$`).test(m[1])));
  if (/\bsonuncu\w*|\bson (?:kart|urun)/.test(text)) ranks.push(state.shown.length - 1);
  const groupWord = text.match(/\b(kadin|erkek|cocuk|unisex|bayan|bay)\b/)?.[1];
  const group = audiences[groupWord] ?? (/\bdamat/.test(text) ? 'erkek' : null);
  const pending = state.pending;
  const numericAnswer = pending?.slots?.length && /^\d{2}(?:\s*(?:ve|[,/ ])\s*\d{2})?[.!]?$/.test(text);
  const budgetAnswer = pending?.askBudget && /^\d{3,6}$/.test(text);
  if (budgetAnswer) text += ' tl';
  // Reuse the guarded parser, keeping catalog references and expected numeric
  // answers local. The optional resolver can supply intent, never a product.
  const cart = /\bsepet/.test(text);
  const clean = cart ? text.replace(/\bsepet\w*/g, 'ürün') : raw;
  const parsed = await niyetCoz(numericAnswer ? `beden ${text}` : budgetAnswer ? text : clean,
    numericAnswer || budgetAnswer ? async () => ({}) : resolve, context);
  if (!parsed.istek) return { text, action: parsed.action, question: parsed.question };
  const colorForm = text.match(/\b(siyah|beyaz|gri|kirmizi|lacivert|mavi|yesil|bej|kahverengi|pembe|sari|mor|turuncu|bordo|krem|haki|antrasit|taba)(?:si|su|i|u|sini|ini|unu|inden|indan)\b/);
  const color = colorForm?.[1] ?? (parsed.istek.renk ? norm(parsed.istek.renk) : null);
  const similar = visual.test(text);
  const owned = ownership.test(text);
  const pin = /\b(?:sabitle\w*|sabit tut|kilitle\w*)\b/.test(text);
  const select = pin || /\b(?:begendim|seciyorum|sectim|sec|bunu alacagim|bunu istiyorum)\b/.test(text);
  const refers = reference.test(text);
  const outfit = complete.test(text) || (refers && parts.length > 0 && /oner|gider|yakis/.test(text));
  const swap = parsed.action === 'swap' || parsed.action === 'cheaper';
  const strict = /(?:tl|₺|lira)\s*(?:alti\w*|ucuz|az\b|dusuk)/.test(text);
  const atLeast = /\ben az\s+\d/.test(text);
  const above = parsed.budgetK != null && (atLeast || /(?:tl|₺|lira)\s*(?:pahali|uzeri\w*|ust[uü]\w*|fazla|yuksek)/.test(text));
  const priceDesc = /\ben pahali\w*\b/.test(text) || above;
  const season = /\byaz(?:lik|in)?\b/.test(text) ? 'yaz' : /\bkis(?:lik|in)?\b/.test(text) ? 'kis' : null;
  if (!parts.length && parsed.istek.parca && !select && !swap && !outfit && !similar) {
    const match = mentions(norm(parsed.istek.parca))[0];
    if (match) parts.push({ ...match, start: text.length, end: text.length });
  }
  return { text, parts, ranks, group, season, color, cart, similar, owned, pin, select, refers, outfit, swap,
    compare: /karsilastir|kiyasla|hangisi daha/.test(text), info: /bilgi|stok|bedenleri|fiyati ne|kac (?:tl|lira)/.test(text),
    code: cart ? null : parsed.code, action: parsed.action, occasion: parsed.istek.ortam, exclude: parsed.exclude.map(norm),
    priceDesc, minK: above ? parsed.budgetK + Number(!atLeast) : null,
    maxK: above || parsed.budgetK == null ? null : parsed.budgetK - Number(strict),
    scope: parsed.scope ?? (/kalan|diger parca/.test(text) ? 'extra' : null), parsed };
}
