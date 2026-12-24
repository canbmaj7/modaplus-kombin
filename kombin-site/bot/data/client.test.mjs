import test from 'node:test';
import assert from 'node:assert/strict';
import { createDataClient, profileFromHistory } from './client.mjs';
import * as contract from './index.mjs';

const date = '2026-12-23T12:00:00+03:00';
const code = n => 'MP' + (990000 + n);
const product = (n, color='Lacivert', options={}) => ({
  groupcode:code(n), product_type:'Ayakkabı', name:'Ürün '+n, description:'',
  color, gender:'kadin', season:'tum_sezon', price:1200, in_stock:true,
  sizes:[{item_id:code(n)+'-38',size:'38',in_stock:true,stock_count:2}],
  ...options,
});
const event = (n, extra={}) => ({product_id:code(n),timestamp:date,...extra});
const fixture = [product(1,'Bej',{product_type:'Elbise',price:1500}),
  product(2),product(3,'Altın',{product_type:'Kolye',price:450}),
  product(4,'Beyaz',{price:900}),product(5),product(6),product(7,'Beyaz'),
  product(8,'Beyaz'),product(9,'Siyah')];
const page = (data,total=data.length) => ({data,total,limit:60,offset:0});
const res = (v,status=200) => new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
const blank = {colors:[],support:{},source:'context'};
const create = handler => {
  const calls=[];
  const client = createDataClient({baseUrl:'http://test.local/api/v1',apiKey:'test-key',
    fetchImpl:async (url,opts)=>{const call={url:new URL(url),opts};calls.push(call);return handler(call);}});
  return {client,calls};
};
const filters = call => call.url.searchParams.get('filter') ?? '';
function codesFrom(call) {
  const match=filters(call).match(/\[groupcode\]\[=\]\[([^\]]+)\]/);
  return match ? match[1].split('||') : [];
}

test('index exports exactly the three agreed async functions', () => {
  assert.deepEqual(Object.keys(contract).sort(),['byCodes','getProfile','search']);
});
test('guest never sends a network request', async () => {
  const {client,calls}=create(()=>{throw Error('unexpected');});
  assert.deepEqual(await client.getProfile(null),blank);
  assert.deepEqual(await client.getProfile(''),blank);
  assert.deepEqual(await client.getProfile('../bad'),blank);
  assert.equal(calls.length,0);
});
test('empty byCodes sends no network request',async()=>{
  const {client,calls}=create(()=>res(page([])));
  assert.deepEqual(await client.byCodes([]),[]);assert.equal(calls.length,0);
});
test('batch lookup is encoded, authenticated, deduplicated and ordered',async()=>{
  const {client,calls}=create(c=>res(page(fixture.filter(p=>codesFrom(c).includes(p.groupcode)))));
  const got=await client.byCodes([code(4),code(2),code(4),code(99)]);
  assert.deepEqual(got.map(p=>p.groupcode),[code(4),code(2)]);
  assert.equal(calls.length,1);assert.equal(calls[0].opts.headers['x-api-key'],'test-key');
  assert.match(filters(calls[0]),/MP990004\|\|MP990002\|\|MP990099/);
});
test('cache protects against mutation; fresh always reloads and drops absent products',async()=>{
  let rows=[product(2)];
  const {client,calls}=create(()=>res(page(rows)));
  let got=await client.byCodes([code(2)]);got[0].price=1;
  assert.equal((await client.byCodes([code(2)]))[0].price,1200);
  assert.equal(calls.length,1);
  rows=[product(2,'Lacivert',{price:1000,sizes:[{item_id:code(2)+'-38',size:'38',in_stock:false,stock_count:0}]})];
  got=await client.byCodes([code(2)],{fresh:true});
  assert.equal(got[0].price,1000);assert.equal(got[0].in_stock,false);
  rows=[];assert.deepEqual(await client.byCodes([code(2)],{fresh:true}),[]);
  assert.deepEqual(await client.byCodes([code(2)]),[]);assert.equal(calls.length,4);
});
test('fresh out-of-stock lookup invalidates cached search and masks inconsistent variants',async()=>{
  let row=product(2);
  const {client,calls}=create(()=>res(page([row])));
  assert.equal((await client.search({size:'38'})).length,1);
  row=product(2,'Lacivert',{in_stock:false}); // stale variant claims stock
  const [fresh]=await client.byCodes([code(2)],{fresh:true});
  assert.equal(fresh.in_stock,false);
  assert.equal(fresh.sizes[0].in_stock,false);
  assert.deepEqual(await client.search({size:'38'}),[]);
  assert.equal(calls.length,3);
});
test('an in-flight search cannot poison caches after a fresh stock check',async()=>{
  let release;
  const earlier=new Promise(resolve=>{release=resolve;});
  const stocked=product(2), soldOut=product(2,'Lacivert',{in_stock:false});
  const {client,calls}=create(()=>calls.length===1 ? earlier : res(page([soldOut])));
  const pendingSearch=client.search({size:'38'});
  const [fresh]=await client.byCodes([code(2)],{fresh:true});
  assert.equal(fresh.in_stock,false);
  release(res(page([stocked])));
  await pendingSearch;
  assert.equal((await client.byCodes([code(2)]))[0].in_stock,false);
  assert.deepEqual(await client.search({size:'38'}),[]);
  assert.equal(calls.length,3);
});
test('catalog search uses correct filters, TL conversion and never substitutes 39 for 38',async()=>{
  const wrong=product(4,'Beyaz',{sizes:[{item_id:code(4)+'-39',size:'39',in_stock:true,stock_count:3}]});
  const tooMuch=product(6,'Lacivert',{price:1200.01});
  const zeroStock=product(7,'Beyaz',{sizes:[{item_id:code(7)+'-38',size:'38',in_stock:true,stock_count:0}]});
  const {client,calls}=create(()=>res(page([product(2),wrong,tooMuch,zeroStock,product(8)])));
  const result=await client.search({q:'klasik ayakkabı',types:['Ayakkabı'],groups:['kadin','unisex'],size:'38',maxK:120000,exclude:[code(8)]});
  assert.deepEqual(result.map(p=>p.groupcode),[code(2)]);
  assert.equal(calls[0].url.searchParams.get('q'),'klasik ayakkabı');
  assert.equal(filters(calls[0]),'[in_stock][=][1]*[product_type][=][Ayakkabı]*[gender][=][kadin||unisex]*[size_in_stock][=][38]*[price][<=][1200.00]*[groupcode][!=][MP990008]');
});
test('60 candidate query plus cheapest 12 when more remain, with merging',async()=>{
  const {client,calls}=create(c=>c.url.searchParams.get('sort')==='price:asc'
    ?res(page([product(4),product(2)],100)):res(page([product(2)],100)));
  const got=await client.search({types:['Ayakkabı']});
  assert.deepEqual(got.map(p=>p.groupcode),[code(2),code(4)]);
  assert.equal(calls[0].url.searchParams.get('limit'),'60');
  assert.equal(calls[1].url.searchParams.get('limit'),'12');
  await client.search({types:['Ayakkabı']});assert.equal(calls.length,2);
});
test('min price and descending order are sent, cached separately and rechecked',async()=>{
  const {client,calls}=create(()=>res(page([product(1),product(2,'Bej',{price:1199.99})])));
  assert.equal((await client.search()).length,2);
  assert.deepEqual((await client.search({minK:120000,priceDesc:true})).map(p=>p.groupcode),[code(1)]);
  assert.match(filters(calls[1]),/\[price\]\[>=\]\[1200\.00\]/);
  assert.equal(calls[1].url.searchParams.get('sort'),'price:desc');
});
test('zero budget is real; zero-priced item is accepted, all nonzero items rejected',async()=>{
  const {client,calls}=create(()=>res(page([product(2),product(4,'Beyaz',{price:0})])));
  assert.deepEqual((await client.search({maxK:0})).map(p=>p.groupcode),[code(4)]);
  assert.match(filters(calls[0]),/\[price\]\[<=\]\[0\.00\]/);
});
test('catalog distinguishes no results from errors and invalid filters',async()=>{
  for(const [status,expected] of [[400,'DATA_BAD_REQUEST'],[401,'DATA_AUTH'],[403,'DATA_AUTH'],[404,'DATA_DOWN'],[500,'DATA_DOWN']]){
    const {client}=create(()=>res({error:'sensitive'},status));
    await assert.rejects(client.search(),e=>e.code===expected&&!e.message.includes('sensitive'));
  }
  const {client,calls}=create(()=>res(page([])));
  assert.deepEqual(await client.search(),[]);
  await assert.rejects(client.search({types:['Ayakkabı]*[price][<=][1']}),e=>e.code==='DATA_BAD_REQUEST');
  await assert.rejects(client.search({maxK:-1}),e=>e.code==='DATA_BAD_REQUEST');
  assert.equal(calls.length,1);
});
test('network failures and malformed JSON/records fail closed',async()=>{
  for(const handler of [()=>{throw Error('private');},()=>new Response('not json'),()=>res({data:[{}],total:1})]){
    const {client}=create(handler);await assert.rejects(client.search(),e=>e.code==='DATA_DOWN');
  }
});
test('malformed products and ambiguous variant identities fail the whole page',async()=>{
  const row=product(2), [v]=row.sizes;
  for(const patch of [
    {groupcode:[code(2)]},{name:' '},{gender:'other'},{product_type:''},{color:' '},
    {stock_count:-1},{sizes:[]},{sizes:[{...v,item_id:' '}]},{sizes:[{...v,size:''}]},
    {sizes:[v,{...v,size:'39'}]},
    {sizes:[v,{...v,item_id:'other',in_stock:false,stock_count:0}]},
  ]){
    const {client}=create(()=>res(page([{...row,...patch}])));
    await assert.rejects(client.search(),{code:'DATA_DOWN'});
  }
  const {client}=create(()=>res(page([row,{...product(4),sizes:[v]}])));
  await assert.rejects(client.search(),{code:'DATA_DOWN'});
});
test('prices must be exact TRY amounts, and the original numeric price survives',async()=>{
  for(const patch of [{currency:'USD'},{price:'19.99'},{price:null},{price:-1},{price:0.001},{price:1200.004},{price:1e15}]){
    const {client}=create(()=>res(page([{...product(2),...patch}])));
    await assert.rejects(client.byCodes([code(2)],{fresh:true}),{code:'DATA_DOWN'});
  }
  const {client}=create(()=>res(page([{...product(2),currency:'TRY',price:19.99}])));
  assert.equal((await client.search({maxK:1999}))[0].price,19.99);
  assert.deepEqual(await client.search({maxK:1998}),[]);
});
test('size filtering is exact and zero aggregate stock overrules a positive variant',async()=>{
  const small=product(2), zero=product(4);
  small.sizes[0].size='S';zero.stock_count=0;
  const {client}=create(()=>res(page([small,zero])));
  assert.deepEqual(await client.search({size:'s'}),[]);
  assert.deepEqual((await client.search({size:'S'})).map(p=>p.groupcode),[code(2)]);
  const [,soldOut]=await client.byCodes([code(2),code(4)],{fresh:true});
  assert.equal(soldOut.in_stock,false);assert.equal(soldOut.sizes[0].in_stock,false);
});
test('code queries reject truncated, duplicated and unrelated rows without caching partial data',async()=>{
  const a=product(2), b=product(4);
  for(const body of [page([],1),page([a],2),page([a,product(5)]),page([a,{...b,groupcode:a.groupcode}]),
    {...page([a]),offset:1},{...page([a]),limit:0}]){
    const {client,calls}=create(()=>res(calls.length===1 ? body : page([b])));
    await assert.rejects(client.byCodes([code(2),code(4)],{fresh:true}),{code:'DATA_DOWN'});
    assert.deepEqual(await client.byCodes([code(2),code(4)]),[b]);
  }
});
test('an older code lookup cannot undo fresh stock, and a failed refresh evicts stale rows',async()=>{
  const pending=Promise.withResolvers();
  const soldOut={...product(2),in_stock:false};
  const {client,calls}=create(()=>{
    if(calls.length===1) return pending.promise;
    if(calls.length===2) return res(page([soldOut]));
    if(calls.length===3) return res({},503);
    return res(page([]));
  });
  const earlier=client.byCodes([code(2)]);
  await client.byCodes([code(2)],{fresh:true});
  pending.resolve(res(page([product(2)])));await earlier;
  assert.equal((await client.byCodes([code(2)]))[0].in_stock,false);
  await assert.rejects(client.byCodes([code(2)],{fresh:true}),{code:'DATA_DOWN'});
  assert.deepEqual(await client.byCodes([code(2)]),[]);
  assert.equal(calls.length,4);
});
test('catalog TTL expires at 60 seconds',async()=>{
  let now=0,calls=0;
  const client=createDataClient({now:()=>now,fetchImpl:async()=>{calls++;return res(page([product(2)]));}});
  await client.search();now=59999;await client.search();assert.equal(calls,1);
  now=60000;await client.search();assert.equal(calls,2);
});
test('missing, false, non-boolean or failed consent never fetches events',async()=>{
  for(const handler of [()=>res({gdpr_optin:false}),()=>res({gdpr_optin:1}),()=>res({},404),()=>res({},401),()=>{throw Error('offline');}]){
    const {client,calls}=create(handler);assert.deepEqual(await client.getProfile('u_1001'),blank);
    assert.equal(calls.length,1);assert.ok(calls[0].url.pathname.endsWith('/attributes'));
  }
});
test('consent checked on every call; revoked consent cannot return cached colors',async()=>{
  let consent=true,clock=0;const calls=[];
  const client=createDataClient({now:()=>clock,fetchImpl:async(url,opts)=>{
    const call={url:new URL(url),opts};calls.push(call);
    if(call.url.pathname.endsWith('/attributes')) return res({gdpr_optin:consent});
    if(call.url.pathname.endsWith('/user/profile')) return res({events:{purchase:[event(2,{event_group_id:'o1'}),event(5,{event_group_id:'o2'})]}});
    return res(page(fixture.filter(p=>codesFrom(call).includes(p.groupcode))));
  }});
  const profile=await client.getProfile('u_1001');
  assert.deepEqual(profile,{colors:['Lacivert'],support:{Lacivert:2},source:'history'});
  const request=JSON.parse(calls.find(c=>c.opts.method==='POST').opts.body);
  assert.deepEqual(request.identifiers,{uuid:'u_1001'});assert.deepEqual(request.attributes,[]);
  assert.ok(request.events.wanted.every(w=>JSON.stringify(w.params)===JSON.stringify(['product_id','event_group_id','is_gift'])));
  profile.colors.push('Siyah');
  assert.deepEqual((await client.getProfile('u_1001')).colors,['Lacivert']);
  assert.equal(calls.filter(c=>c.opts.method==='POST').length,1);
  consent=false;assert.deepEqual(await client.getProfile('u_1001'),blank);
  consent=true;await client.getProfile('u_1001');assert.equal(calls.filter(c=>c.opts.method==='POST').length,2);
  clock=300000;await client.getProfile('u_1001');assert.equal(calls.filter(c=>c.opts.method==='POST').length,3);
});
test('revocation cancels in-flight history and prevents it from repopulating the profile cache',async()=>{
  const started=Promise.withResolvers(), delayed=Promise.withResolvers();
  let consent=true,posts=0;
  const {client}=create(c=>{
    if(c.url.pathname.endsWith('/attributes'))return res({gdpr_optin:consent});
    if(c.opts.method==='POST'){
      posts++;started.resolve();
      return posts===1 ? delayed.promise : res({events:{}});
    }
    return res(page([product(2),product(5)]));
  });
  const first=client.getProfile('u_1001');
  await started.promise;consent=false;
  assert.deepEqual(await client.getProfile('u_1001'),blank);
  delayed.resolve(res({events:{product_detail_page_view:[event(2),event(5)]}}));
  assert.deepEqual(await first,blank);
  consent=true;assert.deepEqual(await client.getProfile('u_1001'),blank);
  assert.equal(posts,2);
});
test('order-only returns suppress matching lines and views, malformed negatives never boost evidence',()=>{
  const events={purchase:[event(2,{event_group_id:'a'}),event(5,{event_group_id:'b'})],
    product_detail_page_view:[event(2),event(5)]};
  for(const order_return of [[{event_group_id:'a',timestamp:date}], [event(2)],
    [event(2,{timestamp:null})],[event(2,{product_id:[code(2)]})],{}]){
    assert.deepEqual(profileFromHistory({...events,order_return},fixture),blank);
  }
  const repurchased={...events,order_return:[{event_group_id:'a',timestamp:date}],
    purchase:[...events.purchase,event(2,{event_group_id:'other'})]};
  assert.deepEqual(profileFromHistory(repurchased,fixture).colors,['Lacivert']);
});
test('profile data failure never blocks shopping',async()=>{
  const {client,calls}=create(c=>c.url.pathname.endsWith('/attributes')?res({gdpr_optin:true}):res({},500));
  assert.deepEqual(await client.getProfile('u_1001'),blank);assert.equal(calls.length,2);
});
test('repeated views are not independent evidence; missing catalog codes do not count',()=>{
  const events={product_detail_page_view:[event(2),event(2),event(2),event(88)]};
  assert.deepEqual(profileFromHistory(events,fixture),blank);
});
test('gift, returned order, removed wishlist and duplicate views do not pollute colors',()=>{
  const events={
    purchase:[event(2,{event_group_id:'a'}),event(5,{event_group_id:'b'}),event(6,{event_group_id:'c',is_gift:true}),event(4,{event_group_id:'r'})],
    order_return:[event(4,{event_group_id:'r'})],
    item_added_to_wishlist:[event(7),event(9)],
    item_removed_from_wishlist:[event(7)],
    product_detail_page_view:[event(6),event(4),event(2),event(2),event(8)],
  };
  assert.deepEqual(profileFromHistory(events,fixture),{colors:['Lacivert'],support:{Lacivert:2},source:'history'});
});
test('return matches only the order and product, not a later valid purchase',()=>{
  const events={purchase:[event(2,{event_group_id:'returned'}),event(2,{event_group_id:'kept'}),event(5,{event_group_id:'other'})],
    order_return:[event(2,{event_group_id:'returned'})]};
  assert.deepEqual(profileFromHistory(events,fixture),{colors:['Lacivert'],support:{Lacivert:2},source:'history'});
});
test('recency and score rank colors; maximum 2 colors and count distinct product ids',()=>{
  const old='2026-10-01T00:00:00+03:00';
  const events={purchase:[event(2,{event_group_id:'a',timestamp:old}),event(5,{event_group_id:'b',timestamp:old}),event(4,{event_group_id:'c'}),event(8,{event_group_id:'d'})]};
  assert.deepEqual(profileFromHistory(events,fixture),{colors:['Beyaz','Lacivert'],support:{Beyaz:2,Lacivert:2},source:'history'});
});
test('at most 20 unique codes are fetched, newest first',async()=>{
  const {client,calls}=create(c=>{
    if(c.url.pathname.endsWith('/attributes'))return res({gdpr_optin:true});
    if(c.opts.method==='POST')return res({events:{product_detail_page_view:Array.from({length:30},(_,i)=>event(i+1,{timestamp:new Date(Date.parse(date)+i*1000).toISOString()}))}});
    return res(page([]));
  });
  await client.getProfile('u_1001');
  const lookup=calls.find(c=>c.url.pathname.endsWith('/catalog/products'));
  assert.equal(codesFrom(lookup).length,20);assert.equal(codesFrom(lookup)[0],code(30));
  assert.equal(codesFrom(lookup).at(-1),code(11));
});
test('product type diagnostic reads API values',async()=>{
  const {client}=create(c=>c.url.pathname.endsWith('/values')?res({data:[{value:'Elbise',count:1}],total:1}):res({ok:true}));
  assert.deepEqual(await client.health(),{ok:true});
  assert.deepEqual(await client.listProductTypes(),[{value:'Elbise',count:1}]);
});
test('profile shares one short deadline across consent, events and catalog',async()=>{
  const calls=[];
  const client=createDataClient({profileTimeoutMs:40,timeoutMs:500,fetchImpl:async(url,opts)=>{
    calls.push(new URL(url).pathname);
    if(url.includes('/attributes')){
      await new Promise(r=>setTimeout(r,25));return res({gdpr_optin:true});
    }
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>resolve(res({events:{}})),300);
      const stop=()=>{clearTimeout(timer);reject(new Error('aborted'));};
      if(opts.signal.aborted) stop();else opts.signal.addEventListener('abort',stop,{once:true});
    });
  }});
  assert.deepEqual(await client.getProfile('u_1001'),blank);
  assert.equal(calls.length,2);
});
