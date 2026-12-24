# Ürün ontolojisi — C veri katmanı

Bu, Kıvrım’ın aday üretimi için **yerel, sürümlü bir ürün indeksi**. `recommend` motoru, canlı katalog adaptörü, profil deposu veya sepet işlemi değildir. Kaynak bağlamı: `Astra-Knowledge/PLAN.md` (`A01/A05/A06`), `Prompt-C-v2-Kivrim.md`, katalog/kullanıcı sözlükleri, `kombin-api/src/veri.mjs` ve `kombin-api/docs/api.md`. Ortak API, Hugging Face ve dış ağ kullanılmadı.

## Kaynaklar ve kapsanan alanlar

| Yerel girdi | Denetim ve veritabanındaki rolü |
|---|---|
| `data/catalog/catalog.csv` | **82.724** beden satırı, **20.181** ayrı `groupcode`; API kaynak kodunun okuduğu yerel girdi. Her satır denetlendi. `item_id` ve `(groupcode, size)` tekil. CSV ürün düzeyinde yinelenen değerlerin varyantlar arasında tutarlı olması şart. `age_group` ve `product_modified_at` yalnız bu izdüşümden alınır. |
| `data/catalog/catalog.json` | CSV’den türetilen **20.181** ürün ve **82.724** varyantla kimlik, ürün alanları, kategori yolu, beden, varyant stoğu ve ürün stok özeti eşleşti. |
| `kombin-site/site/public/products.json` | **20.181** kod; tip, hedef grup, ad, açıklama, marka, renk, görsel yolu, URL, fiyat, beden ve tükenmiş beden kapsamı eşleşti. `oldPrice`, yalnız indirim varsa gösterilen `original_price` olarak kontrol edildi. Mağazanın `category` alanı gezinme bölümü; katalog kategori yoluna çevrilmedi. |
| `taxonomy/taxonomy.sqlite` | **38** ham `product_type` etiketi tam ve büyük/küçük harfe duyarlı eşleşti. `taxonomy_types(type TEXT PRIMARY KEY, ...)` ve `taxonomy_anchor_policies` salt okunur çekilir. Eksik dosya, şema, etiket, C v2 politika satırı ya da hedef/yaş kapsamı eşleşmezse üretim durur. Eş anlamlılar ve diğer taksonomi ilişkileri kopyalanmaz. |

**Ölçülen katalog:** 102 farklı tam kategori yolu, 41 renk etiketi, 292 marka. 19.800 ürünün en az bir stoklu bedeni, 77.594 varyantın pozitif stoğu var; bunlar **fixture sayılarıdır**. Tip bazında 425 Elbise, 3.175 Ayakkabı, 299 Kolye var. CSV’deki tüm `product_modified_at` değerleri `2026-12-22 09:00:00`; kaynak bu alanda saat dilimi vermiyor. Bu değer üretim zamanı veya canlı stok tazeliği değil.

## Model ve sınırlar

- **Gözlenen ilişkiler:** `products` → ham tip, ham renk, sıralı kategori yolu (alt düğüm → üst düğüm), hedef/yaş grubu; `variants` → ürün, tam beden etiketi ve varyant stok fotoğrafı. `product_snapshot` stok özetini varyantlardan türetir. Fiyatlar metindeki ondalık biçimden yuvarlamadan tam sayı TRY kuruşa çevrilir (`99,99 TL` → `9999`); bedenler metin kalır (`38`, `M`, `Standart` eşdeğer değil). `MP44189` yerel örneğinde ürün stoklu iken `36` stok dışı.
- **Politika ayrı:** `styling_slot_policies` yönlü ve sıralı bir kural; `Elbise → footwear/Ayakkabı + jewelry/Kolye` yalnız `kadin/yetiskin` pilotu için. Kaynak ve kapsam saklanır. Üç tipin de bu hedef/yaş grubunda en az bir katalog kaydı bulunduğu doğrulanır; her çiftin uyumu veya mevcut stoğu kanıtlanmaz. Çocuk Elbise için bu kural otomatik genişletilmez. Gömlek/Jean için doğrulanmış ikinci C şablonu eklenmedi.
- **SQLite gerekçesi:** Erişimler kimlik ve beden sorgusu, sınırlı tip/renk/hedef grubu filtresi, kategori yolu ve iki slot bağı. FK’ler, `STRICT` tablolar ve iki aday indeksi yeterli; ayrı graph servisi, vektör deposu veya N² ürün-ürün kenarları gerektirmiyor. `ontology_metadata` kullanılan katalog dosyalarının SHA-256 değerleri, taksonomi etiket/politika özetleri ve fotoğraf niteliğiyle kaynak izi taşır.
- **Olmayan veri:** 82.724 CSV satırında dolu kumaş/malzeme değeri yok. Stil, ortam ve desen için yapılandırılmış alan yok; adı/açıklamayı ham katalog metni olarak saklamak, içeriğini doğrulamaz. `catalog_season_label`, tipten atanmış katalog etiketi; gözlemlenmiş giysi özelliği veya kesin mevsim önerisi değil. Model, görsel işleme, kullanıcı davranışından tip ilişkisi, tahmini malzeme/desen/ortam ve görsel byte’ları dahil edilmedi.
- **Görseller:** 20.181 farklı katalog yolu var; yalnız yol saklanır. Hedef checkout’ta `data/catalog/images` ve `kombin-site/site/public/urunler` yok, bu yüzden hedefte dosya eşleşmesi 0; ekip rehberi dosyaları ayrı paket olarak tanımlar. Ekip denetiminde yerel kardeş etkinlik checkout’unda iki klasör de 20.181 WebP ile bulundu; hedefe kopyalama, indirme veya içerik analizi yapılmadı. Yolun varlığı, görüntünün erişilebilirliği veya görsel özellikleri için kanıt değildir.
- **C’nin sorumluluğu değişmez:** İndeksle yapılan arama yalnız ön eleme. Tam beden, hedef grup, yasak renk, eşsiz kod, sabit/tek değişim, bütçe kapsamı ve çift skoru motorun işidir. Başarı, fiyat/beden/stoğun B’nin `byCodes` taze kontrolüyle doğrulanmasını gerektirir; bu indeks taze kontrolün veya kart/sepete ekleme yetkisinin yerine geçmez.

## Kullanıcı/event sınırı: yalnız toplulaştırılmış denetim

`audit-data.py` kişisel satırları yazdırmaz ve dosya üretmez; olay CSV’sini satır satır işler. Ontoloji üreticisi bu dosyaları **hiç okumaz**. Küçük kullanıcı ve demo JSON’ları sadece toplulaştırılmış kaynak denetimine girer.

- `users.csv`/`users.json`: 1.000 kurgusal profil ve 27 kolon; tür dönüşümünden sonra ortak kimliklerin kolon değerlerinde fark yok. Dolu 977 son ürün referansının hepsi katalogda. `demo-users.json`: 5 kolonlu, 12 farklı profil izdüşümü; 12’si de kaynakla eşleşiyor.
- `events.csv`: **466.451** tekil olay, 19 kolon, 13 olay adı, 977 farklı kaynak kullanıcı. 25 Eylül–23 Aralık 2026 ve zaman sırası ihlali 0. Dolu 247.833 ürün referansının tamamı katalogda; dolu 73.801 `item_id` referansının tamamı ürün ve bedenle uyuşuyor. 3.287 satın alma satırı 1.221 `(user, order)` grubuna ait; 114 satın alma satırı hediye işaretli. 163 iade satırının aynı kullanıcı/sipariş/ürün/varyant satın alma karşılığı var (154 sipariş).
- Bu bağlantılar kişiselleştirmenin doğru veya yetkili olduğunu göstermez. Ad/e-posta, kimlikler, profiller, kişi-ürün kenarları, olaylar ve arama metinleri ürün ontolojisine alınmadı. Profil ayrı B katmanında, v2 izin + doğrulanmış kimlik + `gdpr_optin` ve en az veri ilkesiyle; bu proje verileri kurgusal.

## Yerelde yeniden üretim ve doğrulama

Repo kökünden; hedef Node 24, bağımlılık yükleme gerekmez. Bu çalıştırmalarda yerelde bulunan **Node v26.13.0** kullanıldı; Node 24 çalıştırması yapılmadı. `sqlite3` yalnız örnek SQL için, Python 3 yalnız isteğe bağlı kapsam denetimi için gerekli.

```sh
node kombin-site/bot/engine/taxonomy/build.mjs
node kombin-site/bot/engine/ontology/build.mjs
node --test kombin-site/bot/engine/ontology/ontology.test.mjs
sqlite3 -readonly kombin-site/bot/engine/ontology/ontology.sqlite < kombin-site/bot/engine/ontology/queries.sql
python3 -I kombin-site/bot/engine/ontology/audit-data.py
```

Ontoloji komutu mevcut `ontology.sqlite` dosyasını kendiliğinden değiştirmez. Gerekirse `--replace`; ayrı konum için `--taxonomy <dosya>` ve `--out <dosya>`. Oluşturma geçici kardeş konumda tek transaction ile yapılır; kapsam, `integrity_check`, `foreign_key_check` geçince dosya yayımlanır. Çıktı, SQLite yan dosyaları ve geçici klasör Git dışında. Kaynaklar değişirse tekrar üretmek gerekir; mevcut dosyayı canlı veriye göre güncelleyen bir iş yok.

**Çalıştırma sonucu:** tam katalog derlemesi 20.181 ürün/82.724 varyant/38 tip; `integrity_check = ok`, FK hatası ve kapsam açığı yok. SQL örneği iki pilot slottan 12’şer yerel aday okudu. `--replace` ile tam katalog yeniden üretildi; çıktı dosyasının SHA-256 değeri değişmedi. İzole fixture paketi **4/4**: kuruş + sıfır fiyat, tam beden stoğu, kategori yolu, ayrı politika, eksik/farklı taksonomi, bir kuruş ve stok farkında reddetme, yanlış pilot kapsamı, mevcut dosyayı koruma ve deterministik tekrar üretim.
