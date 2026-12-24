import test from 'node:test';
import assert from 'node:assert/strict';
import {passport,explain,transform,duel,choose,remember,undo} from './styling.mjs';
import {compareOutfits} from './wardrobe.mjs';
const rows=['Siyah','Mavi','Altın','Bej','Gri','Mavi'].map((color,i)=>({
  groupcode:`MP${i+1}`,color,product_type:['Elbise','Ayakkabı','Kolye','Ayakkabı','Kolye','Ayakkabı'][i],
  price:[1500,1200,450,900,100,800][i],in_stock:i!==0,sizes:[{size:[2,4].includes(i)?'STD':'38',in_stock:true,stock_count:1}]
}));
const api=(products=rows)=>({byCodes:async(codes,opts)=>{
  assert.deepEqual(opts,{fresh:true});return products.filter(p=>codes.includes(p.groupcode));
}});
const look=(shoe,chain=3)=>[{code:'MP1'},{code:`MP${shoe}`,size:'38'},{code:`MP${chain}`,size:'STD'}];
const base={fixed:['MP1'],owned:['MP1'],budgetK:200000,options:[look(2),look(4)]};
const one=id=>compareOutfits({...base,options:[look(id)]},api());

test('profil yalnız güncel izinle ve hediye dışı; açık ret üstün',()=>{
  const profile={source:'history',colors:['Mavi','Bej']};
  assert.deepEqual(passport({profile}).colors,[]);
  assert.deepEqual(passport({profile,personalize:true,gift:true}).colors,[]);
  assert.deepEqual(passport({profile,personalize:true,likes:['Gri'],avoid:['Mavi']}).colors,['gri','bej']);
  assert.deepEqual(passport({likes:['Gri'],avoid:['Gri']}).colors,[]);
});
test('gerekçe yalnız doğrulanmış palet, tercih ve tutar içerir',async()=>{
  const r=explain(await one(2),passport({likes:['Mavi','Yeşil']}));
  assert.deepEqual(r.explicit,['mavi']);assert.equal(r.remainingK,35000);assert.equal(explain({status:'confirm'}),null);
});
test('dönüşüm ucuz iki değişim yerine tek parçayı seçer',async()=>{
  const r=await transform({...base,previous:await one(2),options:[look(4,5),look(4)]},api());
  assert.deepEqual(r.changed,['MP4']);assert.equal(r.deltaK,-30000);
});
test('sabitler, yasak renk ve bütçe korunur',async()=>{
  const previous=await one(2);
  for(const extra of [{fixed:['MP1','MP2']},{avoid:['Bej']},{budgetK:100000}])
    assert.equal((await transform({...base,previous,...extra},api())).status,'no_match');
});
test('düello tek taze sorguda iki farklı görünüm bulur, tercih uydurmaz',async()=>{
  let calls=0;
  const pair=await duel(base,{byCodes:(...args)=>{calls++;return api().byCodes(...args)}});
  assert.equal(calls,1);assert.equal(pair.differenceK,-30000);
  assert.equal(choose(pair,1).selected.extraK,135000);assert.match(choose(pair,1).question,/neyi/);assert.equal(choose(pair,2),null);
});
test('aynı tür ve renk, ters sıra veya bütçe aşımı düello değildir',async()=>{
  assert.equal((await duel({...base,options:[look(2),look(6),look(2).reverse()]},api())).status,'no_match');
  assert.equal((await duel({...base,budgetK:140000},api())).status,'no_match');
});
test('geri alma güncel tutarı kullanır ve eski yığını değiştirmez',async()=>{
  const first=await one(2), stack=remember(remember([],first),await one(4));
  assert.equal(remember(stack,{status:'confirm'}),stack);
  const r=await undo(stack,base,()=>true,api(rows.map(p=>p.groupcode==='MP2'?{...p,price:1100}:p)));
  assert.equal(r.result.extraK,155000);assert.equal(r.stack.length,1);assert.equal(stack.length,2);
});
test('stok, bütçe, motor onayı veya kimlik oturumu yoksa geçmişi tüketme',async()=>{
  const stack=remember(remember([],await one(2)),await one(4));
  for(const r of [await undo(stack,base,()=>false,api()),await undo(stack,base,()=>true,api(rows.filter(p=>p.groupcode!=='MP2'))),await undo(stack,{...base,budgetK:140000},()=>true,api())]){
    assert.equal(r.status,'no_match');assert.equal(r.stack,stack);
  }
  assert.equal((await undo([],base,()=>true,api())).status,'no_match');
});
