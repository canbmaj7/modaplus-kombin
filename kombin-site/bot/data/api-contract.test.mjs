// Integration test against the real upstream API code, not the real catalog.
// Synthetic products/users are isolated in memory. An unpacked B package can
// point to the existing repository without changing its branch or files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { createDataClient } from './client.mjs';

const repo = process.env.KIVRIM_TEST_REPO;
const apiUrl = repo
  ? pathToFileURL(join(repo, 'kombin-api', 'src', 'api.mjs'))
  : new URL('../../../kombin-api/src/api.mjs', import.meta.url);
const { createApi } = await import(apiUrl.href);

const shoe = (id, color, price, sizes) => ({
  groupcode:id, name:'Klasik ayakkabı '+id, brand:'Fixture', gender:'kadin',
  product_type:'Ayakkabı', category:['Kadın','Ayakkabı'], color, description:'Klasik',
  price, original_price:price, currency:'TRY', discount_rate:0, season:'tum_sezon',
  image:'/urunler/fixture.webp',url:'/fixture',
  in_stock:sizes.some(s=>s.in_stock),stock_count:sizes.reduce((n,s)=>n+s.stock_count,0),sizes,
});
const variant = (id,size,count) => ({item_id:id+'-'+size,size,in_stock:count>0,stock_count:count});
const products=[
  shoe('MP990002','Lacivert',1200,[variant('MP990002','38',2)]),
  shoe('MP990004','Beyaz',900,[variant('MP990004','38',0),variant('MP990004','39',2)]),
  shoe('MP990005','Lacivert',1300,[variant('MP990005','38',2)]),
  shoe('MP990006','Beyaz',800,[variant('MP990006','38',1)]),
];
test('upstream API HTTP contract: auth, catalog constraints, fresh stock, consent and profile',async(t)=>{
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE events (event_id TEXT, user_id TEXT, event_name TEXT, timestamp TEXT, product_id TEXT, event_group_id TEXT, is_gift TEXT, size TEXT, ts INTEGER)');
  const insert=db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?)');
  const ts='2026-12-23T12:00:00+03:00';
  const rows=[
    ['1','u_1001','purchase','MP990002','o1',null],
    ['2','u_1001','purchase','MP990005','o2',null],
    ['3','u_1001','purchase','MP990006','o3','1'],
    ['4','u_1001','order_return','MP990006','o3',null],
    ['5','u_1001','item_added_to_wishlist','MP990004',null,null],
    ['6','u_1001','item_removed_from_wishlist','MP990004',null,null],
    ['7','u_1001','product_detail_page_view','MP990002',null,null],
    ['8','u_1002','product_detail_page_view','MP990002',null,null],
  ];
  for(const [id,u,name,code,order,gift] of rows)insert.run(id,u,name,ts,code,order,gift,'38',Date.parse(ts));
  const users=[{user_id:'u_1001',email:'fixture1@example.invalid',gdpr_optin:true},
    {user_id:'u_1002',email:'fixture2@example.invalid',gdpr_optin:false}];
  const api=createApi({products,users,db,keys:new Map([['fixture-secret','fixture']])});
  const requests=[];
  const server=createServer((req,res)=>{requests.push(req.method+' '+req.url);return api(req,res);});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  t.after(async()=>{await new Promise(r=>server.close(r));db.close();});
  const baseUrl='http://127.0.0.1:'+server.address().port+'/api/v1';
  const bad=createDataClient({baseUrl,apiKey:'wrong'});
  assert.equal((await bad.health()).ok,true); // health does not prove authorization
  await assert.rejects(bad.search(),e=>e.code==='DATA_AUTH');
  const client=createDataClient({baseUrl,apiKey:'fixture-secret'});
  assert.deepEqual((await client.listProductTypes()).map(v=>v.value),['Ayakkabı']);
  const result=await client.search({types:['Ayakkabı'],groups:['kadin','unisex'],size:'38',maxK:120000,exclude:['MP990006']});
  assert.deepEqual(result.map(p=>p.groupcode),['MP990002']);
  assert.equal((await client.byCodes(['MP990004'],{fresh:true}))[0].sizes[0].in_stock,false);
  assert.deepEqual(await client.getProfile('u_1001'),{colors:['Lacivert'],support:{Lacivert:2},source:'history'});
  assert.equal(requests.filter(r=>r.startsWith('POST')).length,1);
  assert.deepEqual(await client.getProfile('u_1002'),{colors:[],support:{},source:'context'});
  assert.equal(requests.filter(r=>r.startsWith('POST')).length,1);
  users[0].gdpr_optin=false;
  assert.deepEqual(await client.getProfile('u_1001'),{colors:[],support:{},source:'context'});
  assert.equal(requests.filter(r=>r.startsWith('POST')).length,1);
  const sameSearch = {types:['Ayakkabı'],groups:['kadin','unisex'],size:'38',maxK:120000,exclude:['MP990006']};
  assert.deepEqual((await client.search(sameSearch)).map(p=>p.groupcode),['MP990002']);
  products[0].sizes[0].in_stock=false;
  products[0].sizes[0].stock_count=0;products[0].in_stock=false;products[0].stock_count=0;
  assert.equal((await client.byCodes(['MP990002'],{fresh:true}))[0].in_stock,false);
  assert.deepEqual(await client.search(sameSearch),[]);
});
