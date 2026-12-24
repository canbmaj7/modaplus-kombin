// İsteğe bağlı B yardımcıları. Oturum A'ya, ortam ve kesin filtreler C'ye aittir.
import {byCodes} from './index.mjs';
import {compareOutfits} from './wardrobe.mjs';

const key = s => s.trim().toLocaleLowerCase('tr-TR');
const clean = a => [...new Set(a.filter(x=>typeof x==='string' && /^[\p{L} ]{1,32}$/u.test(x) && x.trim()).map(key))];
const parts = r => [...r.existing,...r.missing];
const same = (a,b) => a.code===b.code && a.size===b.size;
const kept = (a,b) => a.filter(x=>b.some(y=>same(x,y))).length;

// Yalnız bu turda izin denetiminden geçmiş profil; geçmiş oturuma yazılmaz.
export function passport({profile,personalize=false,gift=false,likes=[],avoid=[]}={}) {
  const blocked=clean(avoid);
  const explicit=clean(likes).filter(c=>!blocked.includes(c));
  const history=personalize===true && gift===false && profile?.source==='history'
    ? clean(profile.colors).filter(c=>!blocked.includes(c) && !explicit.includes(c)) : [];
  return {explicit,history,avoid:blocked,colors:[...explicit,...history]};
}

export function explain(result, prefs=passport()) {
  if(result?.status!=='within') return null;
  const palette=clean(parts(result).map(x=>x.color));
  return {palette,explicit:palette.filter(c=>prefs.explicit.includes(c)),
    history:palette.filter(c=>prefs.history.includes(c)),scope:result.scope,
    extraK:result.extraK,totalK:result.totalK,remainingK:result.remainingK};
}

// C yalnız geçerli ve tam adayları verir. Tüm seçimler aynı taze fiyat anını kullanır.
async function candidates(input,data) {
  const {options,avoid=[],fixed=[],owned=[]}=input;
  if(!Array.isArray(options)||options.length>144) throw new TypeError('Aday sınırı');
  const blocked=clean(avoid), valid=[];
  const rows=new Map();
  const snapshot={byCodes:async codes=>codes.flatMap(c=>rows.has(c)?[rows.get(c)]:[])};
  const filters={budgetK:input.budgetK,scope:input.scope,fixed,owned};
  // İlk karşılaştırma toplu doğrulama ve kod süzme yapar.
  await compareOutfits({...filters,options},{byCodes:async(codes,opts)=>{
    const products=await data.byCodes(codes,opts);
    for(const p of products) rows.set(p.groupcode,p);
    return products;
  }});
  for(const option of options){
    const result=await compareOutfits({...filters,options:[option]},snapshot);
    if(result.status!=='within') continue;
    if(parts(result).some(p=>!p.color || blocked.includes(key(p.color)))) continue;
    valid.push(result);
  }
  return valid;
}
const no=()=>({status:'no_match'});

// C hedef ortamı kontrol eder. Önce az değişiklik, sonra düşük harcama.
export async function transform(input,data={byCodes}) {
  const previous=input.previous;
  if(previous?.status!=='within'||previous.scope!==(input.scope??'extra')) return no();
  const before=parts(previous), choices=[];
  for(const result of await candidates(input,data)){
    const after=parts(result);
    if(after.length!==before.length || (input.fixed??[]).some(code=>!before.some(p=>p.code===code && after.some(q=>same(p,q))))) continue;
    if(after.some(p=>before.some(q=>q.code===p.code&&!same(p,q)))) continue;
    const changes=after.length-kept(before,after);
    if(!changes) continue;
    choices.push({result,changes,changed:after.filter(p=>!before.some(q=>same(p,q))).map(p=>p.code),
      deltaK:result.amountK-previous.amountK});
  }
  const winner=choices.sort((a,b)=>a.changes-b.changes||a.result.amountK-b.result.amountK)[0];
  return winner?{status:'transformed',...winner}:no();
}

// Aynı ürünlerin sırası, beden veya yalnız kod farkı düello sayılmaz.
export async function duel(input,data={byCodes}) {
  const results=await candidates(input,data);
  const features=r=>parts(r).map(p=>`${key(p.type)}:${key(p.color)}`).sort().join('|');
  for(const [i,a] of results.entries()) for(const b of results.slice(i+1)){
    const left=parts(a),right=parts(b);
    if(left.length!==right.length || features(a)===features(b)) continue;
    if(left.some(p=>right.some(q=>p.code===q.code&&!same(p,q)))) continue;
    return {status:'duel',looks:[a,b],differenceK:b.amountK-a.amountK};
  }
  return no();
}
export function choose(pair,index) {
  if(pair?.status!=='duel'||![0,1].includes(index)) return null;
  return {selected:pair.looks[index],question:'Bu kombinde neyi beğendin: renkleri mi, parçaları mı, fiyatı mı?'};
}

// Yalnız A'nın başarıyla sunduğu kombinlerden kod/beden saklanır.
export function remember(stack,result) {
  if(result?.status!=='within') return stack;
  const option=parts(result).map(({code,size})=>size?{code,size}:{code});
  const last=stack.at(-1);
  if(last?.length===option.length && kept(last,option)===option.length) return stack;
  return [...stack,option].slice(-10);
}
export async function undo(stack,input,approve,data={byCodes}) {
  const target=stack.at(-2);
  if(!target||typeof approve!=='function') return {...no(),stack};
  const [result]=await candidates({...input,options:[target]},data);
  if(!result || await approve(structuredClone(result))!==true) return {...no(),stack};
  return {status:'restored',result,stack:stack.slice(0,-1)};
}
