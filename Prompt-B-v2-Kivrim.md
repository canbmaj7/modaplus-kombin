# B · Kıvrım’ın izinli tercih sinyali ve veri güvenilirliği

Claude'a bu dosyayı `Prompt-B.md` ve `ModaPlus-Plan-v2-Kivrim.md` ile birlikte ver. Eski prompttaki ortak JSON/fixture ve veri sözleşmesi korunur; çelişkide v2 geçerli. Geliştirme onayı verilmediyse yalnız plan bildir. Dal `feat/data`; push/merge yok. Sadece `kombin-site/bot/data/`. Mock fetch ile başla, A/C’yi bekleme. Node 24, ek paket yok.

## 165 dk teslim

1. **40 dk · API.** DATA_API_URL, DATA_API_KEY ve yerel 8080. Gerçek katalog çağrısıyla yetki, yalnız /health değil. URLSearchParams, sınırlı timeout, 400/401/404/5xx ayrımı. Ham profil veya anahtar loglama.
2. **40 dk · Katalog.** `byCodes(codes,{fresh:true})` ve `search({q,types,groups,size,maxK,exclude})`. `size_in_stock` filtre; `sizes` sonuç alanı. Aday cache en fazla 60 sn, son doğrulama bypass. API’deki gerçek product_type değerlerini C’ye ver. 38 yoksa 39’u ikame etme.
3. **55 dk · Stil İpucu, profil değil etiket.** A sadece giriş + `personalize === true` ise çağırır. B ayrıca `gdpr_optin` açık değilse `POST /user/profile` yapmaz. Yalnız gerekli event alanları, en yeni 20 benzersiz kodla katalog join; event’te renk kendiliğinden gelmez. Satın alma 4, favori 2, görüntüleme 1; ürün başına en güçlü sinyal; iade ve hediye etiketlerini ayıkla. En az iki bağımsız kanıtla en çok iki renk. `{colors,support,source}` v1; kapalı/404/zaman aşımında `{colors:[],support:{},source:"context"}`. Misafir ve izin yokken tahmin yok. Profil cache varsa izin kontrolünü atlamasın; önbellekte ham olay veya PII saklama.
4. **30 dk · Test ve prova girdisi.** Girişsiz/kapalı izin, hediyeler, iade, tekrarlar, kanıtsız renk, API hataları ve taze doğrulama. Demo kullanıcılarının gerçek koşullarını D’ye ver; sentetik “Lacivert” tercihini canlı diye gösterme. İki uygun profil yoksa izin açık/kapalı veya misafir karşılaştırması.

## Ortak sözleşme ve sınırlar

D isteğine `context.stylist_v:2, personalize:boolean` ekler; A izin kapalıysa B’yi çağırmaz. B’nin `getProfile`, `byCodes`, `search` dış biçimleri değişmez. A, v2 müşteriye `reply` içinde opsiyonel `[[stil:v2:<JSON>]]` ekler; `status,anchor,changed,deltaK,remainingK,scope`. B işaret üretmez ve maskot için ayrı sorgu eklemez. Fixture: 1.500 TL elbise, 1.200 TL 38 ayakkabı, 450 TL kolye, 900 TL 38 alternatif; stok/beden doğruluğu kişiselleştirmeden önce.

## Kabul ve kesme

Sahte HTTP ile bağımsız test; gerçek ortak veya yerel API’de bir katalog sorgusu. Açık izin olmadan event isteği sıfır, API hatası ile boş ürün ayrımı, 38 tükenirse aksiyon yok. 15.10’da profil gecikirse bağlamsal boş profil; önce katalog adapterini teslim et. P1, yalnız süre varsa favori çıkarma ve görünür Stil İpucu için mevcut iki rengin kullanılması; yeni veri şekli yok. Değişen dosyaları ve gerçekten koşulan testleri raporla.
