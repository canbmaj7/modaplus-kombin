// Manual, server-side verification on your team's actual API. No credentials printed.
import { createDataClient } from './client.mjs';

async function main() {
  const args=process.argv.slice(2);
  const uidAt=args.indexOf('--user');
  const user=uidAt<0?null:args[uidAt+1];
  if(uidAt>=0&&(!/^u_10(?:0[1-9]|1[0-2])$/.test(user??'')||!args.includes('--personalize'))) {
    throw new Error('Demo profil için yalnız u_1001–u_1012 ve açık --personalize onayı kullanın.');
  }
  const client=createDataClient();
  const health=await client.health();
  console.log('Health:',health?.ok===true?'OK':'Beklenmeyen yanıt');
  // Actual protected catalog query, not just /health.
  const sample=await client.search();
  console.log('Katalog sorgusu OK; stoklu aday sayısı:',sample.length);
  console.log('Ürün tipleri:');
  console.table(await client.listProductTypes());
  if(sample.length){
    const p=sample[0];
    const fresh=await client.byCodes([p.groupcode],{fresh:true});
    console.log('Taze doğrulama:',fresh.map(v=>({code:v.groupcode,type:v.product_type,price:v.price,in_stock:v.in_stock})));
  }
  if(user){
    // Run only after the team deliberately opts into the fictional demo profile.
    // B still checks gdpr_optin, does not log raw events, identity details or PII.
    const profile=await client.getProfile(user);
    console.log('Demo Stil İpucu:',JSON.stringify(profile));
  }
}
main().catch(e=>{console.error('Tanılama başarısız:',e.code??'CONFIG',e.message);process.exitCode=1;});
