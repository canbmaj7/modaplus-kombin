# D · Kıvrım’ın 2D karakteri ve mağaza deneyimi

Claude'a bu dosyayı `Prompt-D.md` ve `ModaPlus-Plan-v2-Kivrim.md` ile birlikte ver. Eski prompttaki ortak JSON/fixture ve mağaza akışı temel; çelişkide v2 geçerli. Geliştirme onayı verilmediyse yalnız plan bildir. Dal `feat/site`; push/merge yok. Sadece `kombin-site/site/src/chat.js`, `site/src/stylist/{mascot.js,mascot.css,meta.js}` ve `site/test/stylist.test.js`. Vite + sade JS. `baglanti.js`, `asistan.js`, `store.js`, `main.js`, Vite ayarları değişmesin. A hazır değilse kendi testinde sahte send.

## 165 dk teslim

1. **35 dk · Korunan akış.** `/admin.html` ile custom bot; `collectContext → sendCustom → parseReply → addCards → shop-action`. D yalnız kendi custom bot akışında context’e `stylist_v:2, personalize:boolean` ekler; ayrı sunucu ayarı veya ikinci API yok. Gerçek testte mağazada var olan ürün kodunu kullan. B ile demo ürünlerini doğrula.
2. **35 dk · Meta ve izin.** A yanıtını son kontrol satırına ayır. Orijinal `parseReply` ve kart kodu taraması yalnız temiz gövdede. Kart `textContent`/güvenli DOM; güvenilmeyen HTML yok. Tercih anahtarı varsayılan kapalı, girişsiz devre dışı. Hesap/izin/reset değişiminde yeni session, geçmiş temizliği ve eski response/timer engeli. `shop-action` aynen; seçenek kartı sepet işlemi değildir.
3. **60 dk · Karakter.** Kurdele silueti, kıvrımda iki göz, biri sabit diğeri kıvrılan iki uç; mercan/mürdüm/krem. Tek SVG, sadece CSS transform/opacity; medya, 3D veya yeni paket yok. idle statik → greeting ilk açış → listening girdi/clarify → thinking pending → speaking yanıt → happy doğrulanmış başarı; no_match/error statik yardım. Bir defalık 250–500 ms tepki, sonra idle. Animasyon bekletmez, yazıyı perdelemez. `prefers-reduced-motion`, 390 px, klavye, aria-live=polite, 44 px dokunma hedefi. Kapat ve maskotu gizle ayrı: gizliyken metin asistanı kalır. Mikrofon/ses/P2 yok.
4. **35 dk · Test.** Stok dışı işlem yok, tıklanmadan sepet yok, v1, bozuk/kısmi etiket, yanlış kod, eski yanıt, hesap ve izin değişimi, sınırlı mobil, azaltılmış hareket. 16.25’te P0 yeşilse en fazla bir P1: Sabit İzi ve Kalan Pay etiketi, veriyi yeniden hesaplama.

## Ortak sözleşme

HTTP zarfı v1, ek `context.stylist_v:2, personalize:boolean`. JSON yalnız `reply`. Sadece en sondaki `[[stil:v2:<tek satır JSON>]]` güvenilir custom bağlantının kontrol satırı. Altı alan `status:ok|clarify|no_match|error|hello`, `anchor,changed:MP kodu|null`, `deltaK:işaretli güvenli tamsayı|null`, `remainingK:negatif olmayan güvenli tamsayı|null`, `scope:extra|all|null`. Başarı dışındaki hallerde diğer tüm alanlar null. Kodlar görünür cevap + yerel ürün sözlüğüyle uyuşmalı. Yok/bozuk/uyuşmayan meta → metin, normal kart, kutlama ve kalan rozet yok. Ayrılabilen bozuk son `[[stil:` satırı kullanıcıya görünmez. Örnek: `[[stil:v2:{"status":"ok","anchor":"MP990001","changed":"MP990004","deltaK":-30000,"remainingK":65000,"scope":"extra"}]]`. Yalnız `ok + changed + deltaK<0` → tasarruf animasyonu. Yanıtı okuyup rakam tahmin etme. İlk başarıda sade happy olabilir. Aynı satır iki kez veya eski nesil ise kutlama yok.

## Kabul ve kesme

15.50’de sepet/beden/bütçe akışı kırmızıysa gelişmiş UI’ı birleştirme; statik avatar + metin ya da tamamen v1. A ile gerçek tarayıcı ve model kapalı deneme. Kıvrım hiç kendiliğinden açılmaz ve ses çıkarmaz. Değişen dosyaları, koşulan testleri, kalan riskleri bildir.
