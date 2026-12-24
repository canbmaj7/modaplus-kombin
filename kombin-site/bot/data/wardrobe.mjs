// İsteğe bağlı B yardımcıları. index.mjs ve HTTP sözleşmesi değişmez.
import { byCodes, search } from './index.mjs';

const codeOK = c => typeof c === 'string' && /^MP\d{1,15}$/.test(c);
const money = n => Number.isSafeInteger(n) && n >= 0;
const norm = x => String(x ?? '').trim().toLocaleLowerCase('tr-TR').replaceAll('ı','i').normalize('NFD').replace(/\p{M}/gu,'');
const tl = k => (k / 100).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' TL';
const types = ['Elbise','Gömlek','Tişört','Ceket','Pantolon','Jean','Etek','Ayakkabı','Kolye','Bot','Çanta','Kazak','Bluz'];
const colors = ['Siyah','Beyaz','Mavi','Lacivert','Kırmızı','Gri','Bej','Pembe','Yeşil','Bordo','Mor','Krem','Kahverengi'];
const words = values => new Map(values.map(v=>[norm(v),v]));
const typeMap = words(types), colorMap = words(colors);
const unclear = () => ({status:'clarify', text:'Hangi parça sende? Örneğin “Siyah elbisem var” ya da “MP123 bende” yaz.'});

// Yalnız açık bildirim. Ham mesajı kaydetmez veya API'ye göndermez.
export function wardrobeIntent(message) {
  if (typeof message !== 'string' || message.length > 300) return null;
  const s = norm(message).replace(/[.!]+$/,'');
  if (/^(gardirobum|dolabim)$/.test(s)) return {action:'list'};
  if (/^(gardirobumu|dolabimi) temizle$/.test(s)) return {action:'clear'};
  const remove = s.match(/^(?:dolabimdan |gardirobumdan )?(mp\d{1,15}) (?:cikar|yok|bende yok)$/);
  if (remove) return {action:'remove',code:remove[1].toUpperCase()};
  const add = s.match(/^(?:bende (mp\d{1,15}) var|(mp\d{1,15}) (?:bende|dolabimda|gardirobumda))$/);
  if (add) return {action:'add',code:(add[1] ?? add[2]).toUpperCase()};
  const match = s.match(/^(?:bende |dolabimda |gardirobumda )?(?:bir )?(?:([a-z]+) )?([a-z]+) var$/);
  if (!match) return null;
  const type = typeMap.get(match[2]) ?? typeMap.get(match[2].replace(/(?:im|um|m)$/,''));
  if (!type) return null;
  if (match[1] && !colorMap.has(match[1])) return unclear();
  return {action:'describe',type,color:colorMap.get(match[1]) ?? null};
}

// Bu dizi A'nın tek oturumuna aittir. Bir benzerlik asla otomatik sahiplik değildir.
export async function wardrobeTurn(message, owned = [], data = {byCodes,search}) {
  const intent = wardrobeIntent(message);
  if (!intent) return null;
  const codes = [...new Set(owned.filter(codeOK))];
  if (intent.status === 'clarify') return {...intent,owned:codes};
  if (intent.action === 'clear') return {status:'updated', owned:[]};
  if (intent.action === 'remove') return {status:'updated',owned:codes.filter(c=>c!==intent.code)};
  if (intent.action === 'list') return {status:'list',owned:codes};
  if (intent.action === 'describe') {
    const rows = await data.search({types:[intent.type],q:intent.color});
    const matches = rows.filter(p=>codeOK(p.groupcode) && norm(p.product_type)===norm(intent.type) &&
      (!intent.color || norm(p.color)===norm(intent.color))).slice(0,3).map(p=>p.groupcode);
    return {status:'clarify',owned:codes,matches,text:matches.length ? 'Bunlardan biri seninki mi? Yalnız eşleşiyorsa ürün koduyla “bende” yaz.' : 'Tam eşleşmeyi doğrulayamadım. Ürün kodun var mı?'};
  }
  if (codes.includes(intent.code)) return {status:'updated',owned:codes};
  if (codes.length>=20) return {status:'clarify',owned:codes,text:'Bu oturumda 20 parça var. Hangisini çıkaralım?'};
  const [row] = await data.byCodes([intent.code],{fresh:true});
  if (row?.groupcode !== intent.code) return {...unclear(),owned:codes};
  return {status:'updated',owned:[...codes,intent.code]};
}

// C tam kombinleri (ortam, sabitler, renk, hedef grup ve beden dahil) onaylar.
// Her seçenek [{code,size}, ...] biçiminde; sahip olunan parçalar da listede.
// B yalnız fiyat ve stok kanıtı verir. Bu sonuç bir sepet komutu değildir.
export async function compareOutfits({options,owned=[],budgetK,scope='extra',fixed=[]}, data={byCodes}) {
  if (!money(budgetK) || !['extra','all'].includes(scope) || !Array.isArray(options) || options.length>144 ||
      ![owned,fixed].every(a=>Array.isArray(a) && a.every(codeOK))) throw new TypeError('Geçersiz karşılaştırma');
  const have = new Set(owned);
  const valid = options.filter(a=>Array.isArray(a) && a.length>0 && a.length<=4 &&
    a.every(p=>codeOK(p?.code) && (have.has(p.code) || (typeof p.size==='string' && !!p.size.trim()))) &&
    new Set(a.map(p=>p.code)).size===a.length && fixed.every(c=>a.some(p=>p.code===c)));
  if (!valid.length) return {status:'no_match',reason:'constraints'};
  const codes = [...new Set(valid.flat().map(p=>p.code))];
  const rows = await data.byCodes(codes,{fresh:true});
  const catalog = new Map(rows.map(p=>[p.groupcode,p]));
  let best = null;
  for (const option of valid) {
    let extraK=0, totalK=0;
    const existing=[],missing=[];
    for (const item of option) {
      const p=catalog.get(item.code);
      if (!p || typeof p.price!=='number' || p.price<0 || (item.type && norm(item.type)!==norm(p.product_type)) ||
          (item.color && norm(item.color)!==norm(p.color))) break;
      const priceK=Math.round(p.price*100);
      if (!money(priceK)) break;
      const part={code:item.code,type:p.product_type,color:p.color,priceK};
      if (have.has(item.code)) existing.push(part);
      else {
        if (p.in_stock!==true || !p.sizes?.some(s=>s.size===item.size && s.in_stock===true && s.stock_count>0)) break;
        missing.push({...part,size:item.size});
        extraK+=priceK;
      }
      totalK+=priceK;
    }
    if (existing.length+missing.length!==option.length || !money(totalK)) continue;
    const amountK=scope==='extra'?extraK:totalK;
    if (!best || amountK<best.amountK) best={existing,missing,extraK,totalK,amountK,scope,budgetK};
  }
  if (!best) return {status:'no_match',reason:'unverified'};
  if (best.amountK>budgetK) {
    const overK=best.amountK-budgetK;
    return {status:'confirm',scope,budgetK,amountK:best.amountK,overK,
      text:`Kontrol ettiğim seçeneklerde en düşük ${scope==='extra'?'ek tutar':'toplam değer'} ${tl(best.amountK)}. Sınırın ${tl(overK)} üzerinde. Bütçeni ${tl(best.amountK)} olarak güncellemek ister misin?`};
  }
  return {...best,status:'within',remainingK:budgetK-best.amountK};
}
