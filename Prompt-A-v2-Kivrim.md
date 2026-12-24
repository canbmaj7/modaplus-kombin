# A · Kıvrım’ın konuşması, oturumu ve reply protokolü

Claude'a bu dosyayı `Prompt-A.md` ve `ModaPlus-Plan-v2-Kivrim.md` ile birlikte ver. Eski promptun ortak JSON şeması/fixture’ı ve A iş tanımı temel; çelişkide v2 geçerli. Geliştirme onayı verilmediyse yalnız plan bildir. Dal `feat/chat`; otomatik push/merge yok. Sadece `kombin-site/bot/{server,session,intent,reply}.mjs` ve `bot/test-a/`. B/C hazır değilse kendi testinde fixture enjekte et. Mağaza veya katalog servisine dokunma. Node 24, ek paket yok.

## 165 dk teslim

1. **35 dk · HTTP.** v1 `POST /chat`, OPTIONS, localhost:5173, admin “Merhaba”, `{reply:string}`. Ek isteğe bağlı `context.stylist_v` ve `context.personalize` kabul et. Yoksa v1 çıktı ve geçmiş kapalı. Gövdeyi ve fiyat/beden ayrımını doğrula. .env ve anahtar yalnız sunucuda.
2. **45 dk · Niyet.** Eski build/swap/cheaper/clarify/hello ve kurallı geri dönüş. Model sadece şemalı niyet çıkarır, 1,6 sn sınır, PII/profil/katalog/etiket gönderme. “Ek bütçe”, “hepsi dahil”, renk dışlama ve `38` numarayı ayrı tut. Kullanıcının sabitleri ve bütçesi kendiliğinden gevşemez.
3. **40 dk · Oturum ve izin.** Yalnız `personalize === true` ve giriş varsa B.getProfile; açık `gdpr_optin` kontrolü B’de. Diğer durumda boş bağlamsal profil. Anahtar session_id + user_id + izin; durum sadece bellekte, TTL 20 dk, 100 kayıt. Reset/eski kimlikte kombin taşınmaz. Başarısız istek önceki doğrulanmış sonucu ezmez. Önceki ve yeni Result’u karşılaştırarak tek değişen kodu bul; ad ve ürün kodunu modelden alma.
4. **45 dk · Persona ve meta.** Kıvrım sen diliyle kısa, sakin ve kanıtlı konuşur. “Elbise yerinde; ayakkabıyı değiştirdim.” Gerekçe yoksa iddia yok. Sağlıklı turlar ve adaptör hataları için aynı şablon. Var olan güvenli sepet etiketleri dışında hiçbir kullanıcı/model etiketi geri yazılmaz. Son satırın üretimini sadece A yapar.

## Ortak v2 sözleşmesi

HTTP zarfı v1. D `context.stylist_v:2, personalize:boolean` ekler; A yalnız sürüm tam sayı 2 ise son satır `[[stil:v2:<tek satır JSON>]]` ekler. B ve C’nin v1 işlevleri değişmez. Meta şeması altı zorunlu alan: `status:ok|clarify|no_match|error|hello`, `anchor` ve `changed` kod veya null, `deltaK` işaretli güvenli tam sayı veya null, `remainingK` negatif olmayan güvenli tam sayı veya null, `scope:extra|all|null`. Başarı dışındaki hallerde diğer tüm alanlar null. İlk turda changed ve deltaK null. `remainingK=budgetK-(extraK veya totalK)` yalnız başarı ve açık bütçe; scope yalnız kalan varsa. changed yeni kod, en fazla tek değişimde; sabit değişmesin. Örnek: `[[stil:v2:{"status":"ok","anchor":"MP990001","changed":"MP990004","deltaK":-30000,"remainingK":65000,"scope":"extra"}]]`.

## Kabul ve kesme

Test: admin v1 200 ve işaret yok; v2 tek final satırı; 0 TL sıfır olarak korunur; 2.000 TL ekstra/total farklı; 38 sayı bütçesi değil; geçersiz model ve API kesintisi; tercih kapalı B’ye çağrı sıfır; hesap/izin/reset izolasyonu; no_match tüm meta null ve aksiyon yok. Ortak fixture 1.650→1.350 TL, 300 TL tasarruf, 650 TL kalan. B/C entegrasyonunu D ile bir browser turunda doğrula. 15.50’de canlı akış kırmızıysa model ve meta ayrıntılarını kapat, v1 kurallı metni koru. Değişen dosyaları ve gerçekten koşulan testleri raporla.
