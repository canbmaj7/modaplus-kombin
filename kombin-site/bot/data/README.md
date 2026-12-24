# Kıvrım — B | Veri istemcisi + izinli Stil İpucu

Bu klasör **Prompt-B v1 ve Prompt-B-v2-Kivrim** sözleşmesine göre yazıldı.
Node.js 24+; bağımlılık kurulumu gerekmez. A, C, D ve hazır mağaza/API dosyalarına dokunmaz.
Bu paket kendi başına chatbot değildir; A ve C ile aynı Node sürecinde import edilir.

## Kurulum

ZIP'teki `kombin-site/bot/data/` klasörünü özel ekip reposunda aynı konuma kopyalayın.
Değişiklikleri yalnız `feat/data` dalına ekleyin. Önce test, sonra ekip incelemesi.
Bu teslim otomatik push/merge yapmamıştır.

```bash
cd kombin-site
node --test bot/data/*.test.mjs
```

`client.test.mjs` yalnız B paketine ve Node'a ihtiyaç duyar; paketi repoya
kopyalamadan çalıştırmak için `node --test bot/data/client.test.mjs` kullanın.
`api-contract.test.mjs` ekip reposundaki özgün `kombin-api/src/api.mjs`
ile gerçek HTTP ve bellek içi SQLite kullanır; ürünler ve kullanıcılar sentetiktir.
Orijinal API kaynak kodu bu ZIP içinde yoktur; test repodaki kodu okur.
Paket İndirilenler'de, ekip reposu Masaüstü'ndeyse iki testi de kopyalama,
API anahtarı veya çalışan katalog sunucusu olmadan tek komutla başlatın:

```bash
(cd "$HOME/Downloads/kombin-site" && KIVRIM_TEST_REPO="$HOME/Desktop/modaplus-kombin" node --test bot/data/*.test.mjs)
```

Bu test geçici bir yerel HTTP sunucusu açar. Repo dosyalarını ve Git dalını
 değiştirmez; canlı katalog doğrulaması için alttaki tanılamayı kullanın.

## Ayarlar

`kombin-site/.env` dosyanızda (anahtarları repoya eklemeyin):

```dotenv
DATA_API_URL=http://localhost:8080/api/v1
DATA_API_KEY=
```

Yerel veri API'sini başka terminalde `kombin-api` içinden `npm start` ile açın.
Ortak sunucu kullanılıyorsa organizatörün adresini ve takım anahtarını kullanın.
İstemci adres seçimini tek ayardan okur, ortak API çalışmadığında kendi kendine
başka bir hosta anahtar göndermez. Yerele geçmek için adresi değiştirin, anahtarı
boşaltın ve botu yeniden başlatın. Varsayılan adres yerel 8080'dir.

Canlı ürün ve tip doğrulaması:

```bash
cd kombin-site
node --env-file=.env bot/data/diagnose.mjs
```

Yerel API'de .env oluşturmadıysanız `node bot/data/diagnose.mjs` yeterlidir.
Bu komut önce health sonra yetki gerektiren gerçek katalog sorgusunu, ürün tiplerini
ve bir taze stok sorgusunu çalıştırır. Anahtar/ham profil basmaz.
Etkinlikteki kurgusal demo hesabı için, ancak bilinçli olarak kişiselleştirme açıldıysa:

```bash
node --env-file=.env bot/data/diagnose.mjs --user u_1001 --personalize
```

Aynı komutu ikinci bir demo hesabıyla çalıştırın. Gerçek destekli renk yoksa misafir
ve izinli oturum kıyasını kullanın, sentetik tercihi gerçekmiş gibi göstermeyin.

## A'ya ve C'ye bağlama

`index.mjs` **yalnız üç named export** sunar:

```js
import * as data from './data/index.mjs';

// A (bot/server.mjs): v2 için HER TURDA önce oturum iznini kontrol et.
const profile = user_id && context.personalize === true
  ? await data.getProfile(user_id)
  : { colors: [], support: {}, source: 'context' };

// C'ye enjekte et:
const result = await recommend({ context, intent, profile, previous }, data);
```

A; personalize kapandığında yeni session ID, bekleyen/geç yanıtların yok sayılması
ve eski oturum bağlamının taşınmamasından sorumludur. B'nin getProfile imzasında
personalize yoktur (kararlaştırılmış sözleşme). B, her çağrıda GDPR opt-in'i tekrar
doğrular. Kullanıcı kimliği üretimde güvenilir sunucudan doğrulanmalıdır; bu demo
verisi gerçek kimlik doğrulama yerine geçmez.

```js
// C: tüm tutarlar maxK için kuruş, Product.price için TL.
const shoes = await data.search({
  q: null, types: ['Ayakkabı'], groups: ['kadin', 'unisex'],
  size: '38', maxK: 200000, exclude: ['MP990001']
});
const live = await data.byCodes(chosenCodes, { fresh: true });
```

- `search`: in_stock, type, gender, size_in_stock, TL'ye çevrilmiş fiyat, exclude;
  ilk 60 + gerekiyorsa en ucuz 12 aday, tekrarsız. API sırasına bağlı puan üretmez.
  Bütün katalog taraması değildir; sonuç yoksa "taranan seçeneklerde" denmelidir.
  API filtrasyonundan sonra beden ve fiyatı tekrar kontrol eder.
- `byCodes`: benzersiz MP kodlarını 50'lik gruplar halinde sorgular, istek
  sırasını korur. Bulunamayan kod dönmez. Boş liste çağrı yapmaz.
  `fresh:true` zorunlu son kontrol yoludur; 60 sn katalog cache'ini atlar ve
  önceki arama sonuçlarının önbelleğini geçersiz kılar. Taze kontrolle çakışan
  aramalar eski sonucu önbelleğe geri yazmaz. Ürün stok dışıysa bedenleri de
  kullanılabilir sayılmaz.
- `getProfile`: misafirde sıfır API çağrısı; izin yoksa event isteği yok.
  Beş olay türünü tek profil isteğinde (satın alma, iade, favori ekleme/çıkarma,
  görüntüleme) alır; beden gibi kullanılmayan olay alanlarını istemez. Ham olaylar cache'e yazılmaz. En yeni 20 benzersiz ürün
  katalogla eşleşir; en güçlü sinyal 4/2/1, 30 günden eskiye yarım ağırlık.
  Tam sipariş ve ürün eşleşmesi ile iade edilen alım elenir; eksik sipariş
  kimliği varsa ihtiyatlı davranılır. Hediye ve iade ürünlerinin zayıf
  sinyalleri elenir. Favoriden çıkarma eski favoriyi geçersiz kılar.
  En az iki farklı ürünle kanıtlanmış en çok iki renk ve destek sayısı;
  hata, izin yokluğu veya kanıt yokluğunda boş bağlamsal profil.
  İzin her çağrıda kontrol edilir; beş dakikalık cache yalnız türetilmiş profil.
  Toplam profil işlemi için varsayılan 2.5 sn zaman sınırı.

## Hata sözleşmesi

Katalog isteğinde `DATA_AUTH` (401/403), `DATA_BAD_REQUEST` (400 veya geçersiz
parametre), `DATA_DOWN` (ağ, zaman aşımı, beklenmeyen 404/5xx veya bozuk JSON/şema).
Mevcut olmayan katalog kodunun listede olmaması ve başarı durumundaki boş aday
dizisi normaldir. A, hata halinde sepet komutu üretmemeli. Profil hatası
alışverişi durdurmaz; boş bağlamsal profil döner. 38 yokken 39 önerilmez.
C, son kombin bütçe, uygunluk ve stok kontrolünden ayrıca sorumludur.

## Teslim doğrulaması

- Önceki sürümün teslim notu: Node v24.24.0 üzerinde **22/22** başarılı.
  Bu sayı son stok önbelleği, zaman aşımı ve veri minimizasyonu değişikliklerini kapsamaz.
- Güncel sürüme çelişkili stok ve taze sorguyla çakışan arama için iki regresyon
  testi eklendi. Güncel testler yeniden çalıştırılıp sonuçları kaydedilmeli.
- HTTP entegrasyon testi gerçek API kodunu sentetik SQLite olaylarıyla sınar;
  canlı katalog ve hesap doğrulaması ayrı adımdır.
- Kalan: gerçek takım API adresi/anahtarı veya tam yerel katalog çalıştırıldığında
  `diagnose.mjs` ile gerçek ürün tipi, fiyat, stok ve demo profil sinyallerini doğrulamak.
  Bu ortamda localhost:8080 açık değildi; canlı veriden sonuç uydurulmadı.
- A/C/D kodu mevcut olmadığından uçtan uca tüm chatbot testi yapılmadı.
