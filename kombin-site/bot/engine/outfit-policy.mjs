import { aliasKey as norm, pilot, slots, sizeFamily } from './taxonomy/definitions.mjs';

// Styling choices, not catalog facts. Explicit requests override these defaults.
const slotOf = new Map(slots.flatMap(([slot, , types]) => types.map(type => [type, slot])));
const aliases = new Map([...slotOf].flatMap(([type, slot]) => [[norm(type), slot], [slot, slot]]));
export const targetSlot = name => aliases.get(norm(name ?? ''));
export const productSlot = type => slotOf.get(type);

export function outfitTypes(type, group, occasion, season) {
  const summer = /^yaz/.test(norm(season ?? ''));
  const formal = ['ofis', 'davet', 'dugun'].includes(norm(occasion ?? ''));
  const sport = norm(occasion ?? '') === 'spor';
  const trousers = group === 'unisex' || group === 'cocuk' ? 'Jean' : 'Pantolon';
  const bottom = summer && !formal && group !== 'unisex' ? 'Şort' : trousers;
  const top = formal && group !== 'unisex' ? 'Gömlek' : 'Tişört';
  const shoes = summer && !formal && !sport ? 'Sandalet & Terlik' : 'Ayakkabı';
  switch (productSlot(type)) {
    case 'one_piece': return group === 'cocuk' ? [shoes, 'Sırt Çantası'] : pilot.targets.map(([, t]) => t);
    case 'outfit_set': return ['Ayakkabı', group === 'erkek' ? 'Kravat' : 'Çanta'];
    case 'top': return [bottom, shoes];
    case 'bottom': return [top, shoes];
    case 'footwear': case 'outerwear': return [top, bottom];
    case 'bag': case 'belt': case 'neckwear': case 'headwear': case 'jewelry':
    case 'small_accessory': case 'watch': case 'eyewear': return [top, trousers];
    default: return [];
  }
}

const sized = new Set(['top', 'bottom', 'outerwear', 'footwear', 'one_piece', 'outfit_set', 'belt']);
export const sizeSlots = types => types.map(productSlot).filter(slot => sized.has(slot));

// Do not convert a letter size into a trouser number, or an adult size into a child's age.
export function sizeQuestion(targets, sizes, group) {
  const missing = [];
  for (const [slot, type] of targets) {
    if (!sized.has(slot)) {
      sizes[slot] ??= 'Standart';
      continue;
    }
    const size = String(sizes[slot] ?? '');
    const family = sizeFamily(type, size);
    let expected = 'letter';
    if (slot === 'footwear') expected = 'shoe_number';
    else if (group === 'cocuk') expected = 'child_age';
    else if (slot === 'belt') expected = 'belt_number';
    else if (['Pantolon', 'Jean'].includes(type)) expected = 'trouser_number';
    if (family === expected && (expected !== 'shoe_number' || /^\d{2}$/.test(size))) sizes[slot] = size;
    else missing.push([slot, slot === 'footwear' ? 'ayakkabı numaran' : `${type.toLocaleLowerCase('tr')} bedenin`]);
  }
  if (!missing.length) return null;
  const parts = missing.map(([, label]) => label).join(' ve ');
  return { missingSlots: missing.map(([slot]) => slot), question: `${parts[0].toLocaleUpperCase('tr')}${parts.slice(1)} kaç?` };
}
