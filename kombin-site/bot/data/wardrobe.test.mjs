import test from 'node:test';
import assert from 'node:assert/strict';
import {wardrobeIntent, wardrobeTurn, compareOutfits} from './wardrobe.mjs';

const product=(id,price,type,color,size,count=1)=>({groupcode:`MP${id}`,price,product_type:type,color,in_stock:count>0,sizes:[{size,in_stock:count>0,stock_count:count}]});
const catalog=[product(1,1500,'Elbise','Siyah','M',0),product(2,1200,'Ayakkabı','Bej','38'),product(3,450,'Kolye','Altın','Standart'),product(4,900,'Ayakkabı','Gri','38'),product(5,100,'Ayakkabı','Gri','39')];
const data={byCodes:async(codes,opts)=>{assert.deepEqual(opts,{fresh:true});return catalog.filter(p=>codes.includes(p.groupcode));},search:async()=>[product(6,800,'Elbise','Siyah','M'),catalog[2]]};
const look=(id)=>[{code:'MP1'},{code:`MP${id}`,size:'38'},{code:'MP3',size:'Standart'}];
const input={owned:['MP1'],fixed:['MP1'],budgetK:200000,options:[look(2),look(4),look(5)]};

test('satın alma, hediye veya soru sahiplik değildir',()=>{
  for(const s of ['MP1 aldım','MP1 hediye','MP1 bende mi?','MP1 bende değil','2.000 TL bütçem var']) assert.equal(wardrobeIntent(s),null);
});
test('tanım yalnız eşleşme sorar, kod onayı gerekir',async()=>{
  const r=await wardrobeTurn('Siyah elbisem var',[],data);
  assert.deepEqual(r.matches,['MP6']); assert.deepEqual(r.owned,[]);
  assert.equal((await wardrobeTurn('MP77 bende',[],data)).status,'clarify');
});
test('stokta olmayan sahip olunanı koru; tekrarlama, sil ve sıfırla',async()=>{
  const r=await wardrobeTurn('MP1 bende',[],data);
  assert.deepEqual(r.owned,['MP1']);
  assert.deepEqual((await wardrobeTurn('MP1 bende',r.owned,data)).owned,r.owned);
  assert.deepEqual((await wardrobeTurn('MP1 çıkar',r.owned,data)).owned,[]);
  assert.deepEqual((await wardrobeTurn('Gardırobumu temizle',r.owned,data)).owned,[]);
  assert.deepEqual((await wardrobeTurn('Dolabım',[],data)).owned,[]);
});
test('en ucuz uygun 38, sahip olunanı yeniden satın alma',async()=>{
  const r=await compareOutfits(input,data);
  assert.equal(r.status,'within');assert.equal(r.remainingK,65000);assert.equal(r.totalK,285000);
  assert.deepEqual(r.missing.map(p=>p.code),['MP4','MP3']);assert.deepEqual(r.existing.map(p=>p.code),['MP1']);
});
test('tüm değer ile ek bütçe ayrı, aşım onaydır ve aksiyon üretmez',async()=>{
  const r=await compareOutfits({...input,scope:'all'},data);
  assert.equal(r.overK,85000);assert.equal(r.status,'confirm');assert.ok(!r.missing);assert.doesNotMatch(r.text,/MP\d|\[\[/);
  assert.equal(input.budgetK,200000);
});
test('sıfır, sınır ve tek kuruş',async()=>{
  for(const [budgetK,over] of [[0,135000],[134999,1],[135000,0]]){
    const r=await compareOutfits({...input,budgetK},data);
    assert.equal(r.status,over?'confirm':'within');assert.equal(r.overK??0,over);
  }
});
test('yanlış beden, eksik sabit veya tekrarlı kod çözüm değildir',async()=>{
  for(const option of [look(5),look(2).slice(1),[...look(2),look(2)[1]]]) assert.equal((await compareOutfits({...input,options:[option]},data)).status,'no_match');
});
test('yeniden kontrolde fiyat artışı ve stok kaybı dikkate alınır',async()=>{
  const changed={byCodes:async()=>catalog.map(p=>p.groupcode==='MP4'?{...p,in_stock:false}:p.groupcode==='MP2'?{...p,price:1600}:p)};
  assert.equal((await compareOutfits(input,changed)).overK,5000);
});
test('API kesintisi bütçe sorunu diye gösterilmez',async()=>{
  await assert.rejects(compareOutfits(input,{byCodes:async()=>{throw Error('offline');}}),/offline/);
});
