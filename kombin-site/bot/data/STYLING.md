# Kıvrım · B modülünü sohbete bağlama

Bu dosyalar isteğe bağlıdır. `data/index.mjs` değişmedi. Yeni durumlar yalnız sunucu içindir; HTTP v2 durumlarına veya sepet işaretlerine eklenmez. A/C/D bağlantısı ve canlı test henüz yapılmadı.

## A — oturum ve onay

`bot/server.mjs` içinde ayrı modüllerden içe aktar:

```js
import { wardrobeTurn, compareOutfits } from './data/wardrobe.mjs';
import { passport, explain, transform, duel, choose, remember, undo } from './data/styling.mjs';
```

1. Mevcut kimlik, izin ve süre kontrollerinden sonra `owned`, `likes`, `avoid`, `stack`, `pending` alanlarını sadece o oturumda tut. Oturum yenilenince temizle; `kaydet` yazımlarında aynı oturumun alanlarını koru. Hediye akışını ayır. Satın alma geçmişi gardırop değildir.
2. Öneriden önce `const turn = await wardrobeTurn(message, owned, data)` çağır. `null` normal akış. `clarify` ise `turn.text` ile doğrulama iste. `matches` benzer adaydır, sahiplik değildir. `updated` veya `list` ise `turn.owned` kullan. Komutlar: “Siyah elbisem var”, “MP123 bende”, “Dolabım”, “MP123 çıkar”, “Gardırobumu temizle”. Katalog dışı giysi otomatik eşlenmez. Sahiplik değişince eski teklifi ve geçmişi temizle.
3. `passport({profile,personalize,gift,likes,avoid})`: signed-in, izinli ve hediye dışı durumda A her tur B.getProfile çağrısını yeniler. Diğer durumlarda profil verme. Yalnız açık beyanla likes/avoid dizilerini güncelle. Renk kaldırmada iki diziyi de ele al; geçmişten gelen rengi istemiyorsa avoid içine al. Sonuçtaki `colors` tercih sırası, `avoid` kesin filtredir. Geçmişten türetilen renkleri oturuma kopyalama.
4. Başarılı ve kullanıcıya gerçekten gösterilen `within` sonucunda `stack = remember(stack, result)` çağır. Son 10 kayıt kod ve bedenden oluşur. `await undo(stack, input, approve, data)` için `approve` C'nin mevcut kişi, ortam, sabitler ve diğer koşulları kontrol eden fonksiyonu olmalı; yalnız tam `true` kabul edilir. Geri dönüşü A'nın son doğrulaması da geçince `stack` ve aktif kombini birlikte değiştir. Hata veya stok kaybında ikisini de koru.

## C — aday üretimi, maliyet ve seçim

İlk kapsam eldeki bir ana parça ve iki yeni ek ürün. C'nin mevcut `recommend(input,data)` imzası değişmesin. Yeni oturum bilgileri ve teklif tutarının modüller arasında nasıl taşınacağı için A ve C önce anlaşmalı.

```js
// options: C'nin ortam, hedef grup, beden, yasak renk ve sabitlerle uyumlu
// bulduğu en fazla 144 tam kombin; yenilerde size metin olarak zorunlu.
const input = { options, owned, fixed, budgetK, scope, avoid };
const check = await compareOutfits(input, data);
```

- `options` örnek biçimi: `[[{code:'MP1'},{code:'MP2',size:'38'},{code:'MP3',size:'STD'}]]`. Örnekte `owned` ve `fixed` ikisi de `['MP1']`. Sahip olunan ana parça dışında bir ürünün eski A hesabını değiştirme. `extra` sahip olunmayanların bedeli; `all` toplam katalog değeri. Tutarlar kuruş. `compareOutfits` renk yasağını kendi başına uygulamaz; C her adayda önceden uygular.
- Önce normal öneri. Uygun sonuç yoksa C yalnız teşhis için fiyat tavanı dışındaki adayları da toplayabilir. Diğer kesin filtreler aynen kalır. `within`: `existing` sende, `missing` alınacaklar. Tam katalog nesnelerini ve bedenleri yeniden doğrula; A'nın `items` alanına yalnız iki yeni ürün girsin. Stok dışı ana parçayı A reddederse kontrolü atlama.
- `confirm`: `yanit(v2,'clarify',check.text)` ile soru sor. Eski limiti koru; teklif tutarını bu istek sürümüne bağla. Ret, değişen istek veya süre aşımında sil. Açık onaydan sonra yeni tutarla yeniden ara ve fiyat/stok doğrula. Aşım sürüyorsa tekrar sor. `no_match` ya da hata bütçe ispatı değildir. Tüm katalog için en düşük fiyat iddiasında bulunma.
- `await transform({...input,previous},data)` için önce C hedef ortama uygun tam kombinleri üretsin. `previous` son `within` sonucudur. En az değişiklik, sonra düşük maliyet tercih edilir. `deltaK` önceki gösterilen tutara göre imzalı farktır. Birden fazla değişiklik varsa tek değişim işareti üretme; A'nın tek parça değişim akışında yalnız `changes===1` kabul et.
- `const pair = await duel(input,data)` iki farklı tür/renk bileşimi arar. `choose(pair,0)` veya `choose(pair,1)` seçimin ardından hangi özelliğin beğenildiğini sorar. Seçilen görünümü tekrar doğrulayıp sonraki öneriye temel al; tercihleri ancak açık yanıttan sonra değiştir. İç sonuçları doğrudan chat cevabı olarak kullanma.

## D — kullanıcıya gösterim

`explain(result,prefs)` doğrulanmış palet, açık tercih ve izinli geçmiş eşleşmeleri, ek tutar, toplam değer ve kalanı verir. Ortam gerekçesini yalnız C kanıt verirse ekle. Palet için güvenli renk sözlüğü ve metin adları kullan. Mevcut kart tarayıcı MP kodlarını algıladığı için eldeki parçaları eylemsiz adlarla göster. Karşılaştırma ve onay ekranlarında otomatik kart üretme. Yeni yapılandırılmış alanlar gerekiyorsa önce ortak sözleşme onayı al.

İstek sırasında maskot düşünür; `clarify` dinler. Yalnız doğrulanmış `ok` ve negatif `deltaK` tasarruf tepkisi üretir. `changed` varsa tek kart vurgulanır. Hata ve `no_match` kutlanmaz.

## Kontrol ve jüri provası

`kombin-site` içinde Node 24+: `node --test bot/data/*.test.mjs` ve ayrıca `npm test`. Yeni testler yapay veri kullanır. Canlı provada kodları güncel katalogdan seç; kullanıcı değişimi, izin iptali, reddedilmiş bütçe ve stoğu bitmiş geri alma durumlarını ayrıca dene.

**Örnek akış, canlı ölçüm değil:** “Siyah elbisem var” → doğru ürünü açıkça onayla → “38 numara ayakkabı ve kolye, ek bütçe 2.000 TL.” Örnek ayakkabı 900 TL, kolye 450 TL; kalan 650 TL. Limiti 1.300 TL'ye indir: 50 TL fark için izin sorulur. Reddet; limit korunur. Ardından 2.000 TL'yi açıkça onayla, iki görünümden birini seç, tek parçayla ortam değiştir ve geri al. Stok değiştiyse eski görünüm geri gelmemeli.
