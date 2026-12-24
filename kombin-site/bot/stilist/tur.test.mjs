// Dolap, bütçe onayı, geri al, iki seçenek ve ortam değişimi: gerçek sohbet sunucusu, yapay katalog, LLM kapalı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatServer } from '../server.mjs';
import { recommend } from './index.mjs';
import * as stil from './tur.mjs';

const urun = (n, product_type, color, price, sizes, ek = {}) => ({
  groupcode: `MP${n}`, name: `${color} ${product_type}`, product_type, color, price, gender: 'kadin', season: 'tum_sezon', in_stock: true,
  sizes: sizes.map((size) => ({ size, in_stock: true, stock_count: 3 })), ...ek,
});
const urunler = () => [
  urun(1, 'Gömlek', 'Beyaz', 1500, ['S', 'M']), urun(2, 'Elbise', 'Siyah', 3000, ['S']), urun(3, 'Elbise', 'Siyah', 300, ['S'], { gender: 'cocuk' }),
  urun(10, 'Pantolon', 'Siyah', 1000, ['28']), urun(11, 'Jean', 'Mavi', 700, ['28']), urun(12, 'Etek', 'Gri', 900, ['28']),
  urun(20, 'Ayakkabı', 'Siyah', 2000, ['37']), urun(21, 'Ayakkabı', 'Kahverengi', 900, ['37']), urun(22, 'Bot', 'Bej', 1200, ['37']), urun(30, 'Çanta', 'Gri', 400, ['Standart']),
];

async function kur(t, { profil } = {}) {
  let katalog = urunler();
  const data = {
    byCodes: async (codes) => codes.flatMap((c) => katalog.filter((p) => p.groupcode === c)),
    search: async ({ q = null, types, groups = [], maxK = null, exclude = [] }) => katalog.filter((p) => p.in_stock && types.includes(p.product_type) && (!groups.length || groups.includes(p.gender)) &&
      !exclude.includes(p.groupcode) && (maxK === null || p.price * 100 <= maxK) && (!q || p.name.toLocaleLowerCase('tr-TR').includes(q.toLocaleLowerCase('tr-TR')))),
    getProfile: async () => profil,
  };
  const sec = async () => { throw new Error('kapalı'); };
  const server = createChatServer({ recommend: (i, d) => recommend(i, d, { sec }), stil, data, resolve: async () => ({}) }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  const sor = async (message, { session = 's', user_id = null, context = { product: 'MP1' }, v = 2 } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, session_id: session, user_id, context: { ...context, stylist_v: v } }) });
    const { reply } = await res.json(), isaret = /\[\[stil:v2:(\{.*\})\]\]/.exec(reply)?.[1];
    return { reply, ...(isaret && JSON.parse(isaret)), kodlar: [...reply.matchAll(/\[\[sepet:(MP\d+)/g)].map((m) => m[1]) };
  };
  return { sor, degistir: (code, ek) => { katalog = katalog.map((p) => (p.groupcode === code ? { ...p, ...ek } : p)); } };
}

test('kombin gerekçesiyle gelir; v1 cevabı değişmez', async (t) => {
  const { sor } = await kur(t);
  const r = await sor('Buna ne yakışır?');
  assert.equal(r.status, 'ok');
  assert.match(r.reply, /Renkler: beyaz/);
  assert.doesNotMatch((await sor('Buna ne yakışır?', { session: 'v1', v: 1 })).reply, /Renkler|\[\[s(or|til):/);
});
test('bütçe aşımı sorulur; ret limiti korur, onay yeni tutarla kurar', async (t) => {
  const { sor } = await kur(t);
  const teklif = await sor('Ek bütçem 1.000 TL');
  assert.equal(teklif.status, 'clarify');
  assert.match(teklif.reply, /1\.600,00 TL.*600,00 TL üzerinde.*\[\[sor:Evet, bütçemi güncelle\]\]/s);
  assert.deepEqual(teklif.kodlar, []);
  assert.match((await sor('Hayır, aynı kalsın')).reply, /1\.000 TL olarak kaldı/);
  assert.equal((await sor('Buna ne yakışır?')).status, 'clarify', 'eski limit hâlâ geçerli');
  const r = await sor('Evet, bütçemi güncelle');
  assert.deepEqual([r.status, r.remainingK, r.kodlar], ['ok', 0, ['MP11', 'MP21']]);
});
test('onay beklerken fiyat artarsa yeniden sorulur; araya giren mesaj teklifi düşürür', async (t) => {
  const { sor, degistir } = await kur(t);
  await sor('Ek bütçem 1.000 TL');
  degistir('MP11', { price: 800 });
  assert.match((await sor('evet')).reply, /1\.700,00 TL/);
  await sor('Dolabım');
  assert.notEqual((await sor('evet')).status, 'ok');
});
test('dolap: tanım yalnızca sorar, kod onaylar, eldeki parça yeniden önerilmez', async (t) => {
  const { sor } = await kur(t);
  const tanim = await sor('Siyah elbisem var', { context: {} });
  assert.match(tanim.reply, /\[\[sor:MP2 bende\]\]/);
  assert.doesNotMatch(tanim.reply, /MP3/, 'çocuk ürünü yetişkine çıkmaz');
  assert.match((await sor('Dolabım', { context: {} })).reply, /boş/);
  await sor('MP2 bende', { context: {} });
  const r = await sor('ne yakışır?', { context: {} });
  assert.equal(r.anchor, 'MP2');
  assert.match(r.reply, /Ana parça dolabından/);
  const ilk = await sor('Buna ne yakışır?', { session: 'b' });
  assert.match((await sor(`${ilk.kodlar[0]} bende`, { session: 'b' })).reply, /yenileyelim mi/);
  const yeni = await sor('MP1 ile ne yakışır?', { session: 'b' });
  assert.ok(yeni.status === 'ok' && !yeni.kodlar.includes(ilk.kodlar[0]));
  assert.match((await sor('Dolabım', { session: 'c' })).reply, /boş/, 'dolap başka oturuma geçmez');
});
test('geri al önceki kombini, onun renk kuralını ve bütçeyi getirir; stok bittiyse askıdaki kalır', async (t) => {
  const { sor, degistir } = await kur(t);
  assert.match((await sor('Geri al')).reply, /önceki bir kombin yok/);
  const ilk = await sor('Buna ne yakışır?'), ikinci = await sor('Siyah olmasın');
  assert.ok(ilk.kodlar.includes('MP10') && !ikinci.kodlar.includes('MP10'));
  const geri = await sor('Geri al');
  assert.deepEqual([geri.status, geri.kodlar], ['ok', ilk.kodlar]);
  await sor('Siyah olmasın');
  degistir('MP10', { in_stock: false, sizes: [] });
  const red = await sor('Geri al');
  assert.equal(red.status, 'clarify');
  assert.match(red.reply, /koruyorum/);
  assert.equal((await sor('Daha ucuz olsun')).anchor, 'MP1');
});
test('iki seçenek: seçilen kurulur, renk tercihi yalnızca açık cevapla yazılır', async (t) => {
  const { sor } = await kur(t);
  const iki = await sor('İki seçenek göster');
  assert.equal(iki.status, 'clarify');
  assert.doesNotMatch(iki.reply, /MP\d/);
  const r = await sor('İkinciyi seç');
  assert.equal(r.status, 'ok');
  assert.match(r.reply, /neyi beğendin.*\[\[sor:Renkleri\]\]/s);
  assert.doesNotMatch(r.reply, /sevdiğini söylemiştin/);
  const not = await sor('Renkleri');
  assert.match(not.reply, /Not aldım/);
  assert.match((await sor('Buna ne yakışır?', { session: 'yeni' })).reply, /^(?!.*sevdiğini söylemiştin)/s);
});
test('ortam değişimi en az parçayı değiştirir ve uygunsuzu bırakmaz', async (t) => {
  const { sor } = await kur(t);
  const r = await sor('Buna günlük ne yakışır?');
  const u = await sor('Bunu davete uyarla');
  assert.equal(u.status, 'ok');
  assert.ok(!u.kodlar.includes('MP11') && !u.kodlar.includes('MP22'), 'davette jean ve bot olmaz');
  assert.deepEqual([r.kodlar.filter((k) => u.kodlar.includes(k)).length, u.kodlar.includes(u.changed), r.kodlar.includes(u.changed)], [1, true, false]);
});
test('renk tercihi oturumda kalır, hediyeye karışmaz, silinebilir', async (t) => {
  const { sor } = await kur(t);
  assert.match((await sor('Siyah sevmem')).reply, /istemediklerin siyah/);
  assert.ok(!(await sor('Buna ne yakışır?')).kodlar.some((k) => ['MP10', 'MP20'].includes(k)));
  assert.match((await sor('Renk tercihlerimi sil')).reply, /sildim/);
  assert.ok((await sor('Buna ne yakışır?')).status === 'ok');
});
test('alışveriş geçmişi yalnızca izinle ve hediye dışında kullanılır', async (t) => {
  const { sor } = await kur(t, { profil: { colors: ['Kahverengi', 'Siyah'], support: {}, source: 'history' } });
  const izinli = { user_id: 'u_1', context: { product: 'MP1', personalize: true } };
  assert.match((await sor('Buna ne yakışır?', izinli)).reply, /alışveriş geçmişinde/);
  assert.doesNotMatch((await sor('Hediye için ne yakışır?', { ...izinli, session: 'h' })).reply, /geçmişinde/);
  assert.doesNotMatch((await sor('Buna ne yakışır?', { user_id: 'u_1', session: 'i' })).reply, /geçmişinde/);
});
