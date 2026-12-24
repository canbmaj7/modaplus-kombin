# C paketi — ürün verisi, taksonomi ve ontoloji

## Tasarım sınırı

- **Taksonomi** katalogdaki gözlenen sınıfları, arama eş anlamlılarını ve elle tanımlanan kombin yuvası kurallarını ayırır. Bir kuralın tanımlanması, katalogda o kombin için uygun stok olduğu anlamına gelmez.
- **Ürün ontolojisi** gözlenen ürün–tip ve ürün–varyant ilişkilerini sorgulanabilir tutar. Bunlar yerel katalog anlık görüntüsünden gelir; sipariş veya canlı stok kaynağı değildir. Kombin motoru B adaptörüyle seçilen ürünleri tekrar doğrulamalıdır.
- Ürün ve beden kimliği iki ayrı düzeydir (`groupcode`/mağaza `code`, beden satırında `item_id`). Stoklu ürün her bedenin stokta olduğu anlamına gelmez. Bütçe ve beden filtreleri motorun zorunlu kurallarıdır; ilişki veya tercih puanı bunları geçersiz kılamaz.
- Kullanıcı profili, olaylar ve görsel dosyalarının kendisi DB’ye eklenmez. Katalogda güvenilir, ayrı stil/ortam/desen alanı veya dolu kumaş/malzeme alanı yoktur; bunlar gözlenmiş özellik gibi yazılmaz. Hugging Face ve semantik/görsel çıkarım bu aşamaya dahil değil.

## Kurulum ve kontrol

Komutları `modaplus-kombin/` kökünde çalıştır. Harici DB servisi, npm paketi, API anahtarı veya model gerekmiyor; Node’un yerleşik SQLite modülü kullanılıyor. Önce taksonomi üretilir; ontoloji, taksonominin gözlenen tiplerini doğrulayıp sözleşmedeki kural satırlarını içe alır.

```bash
node kombin-site/bot/engine/taxonomy/build.mjs
```

```bash
node kombin-site/bot/engine/ontology/build.mjs
```

```bash
node --test kombin-site/bot/engine/taxonomy/taxonomy.test.mjs kombin-site/bot/engine/ontology/ontology.test.mjs kombin-site/bot/engine/data-integration.test.mjs
```

Yerel çıktılar `taxonomy/taxonomy.sqlite` ve `ontology/ontology.sqlite`. Üstteki ontoloji komutu ilk üretim içindir; mevcut yerel çıktıyı kasıtlı olarak yenilemek için `--replace` gerekir. SQLite burada ürün–tip, ürün–varyant ve şablon–yuva gibi bilinen ilişkiler için kullanılıyor; bu bir RDF/OWL çıkarım motoru değil. Şema, kurallar ve üretim komutları sürümlenebilir; yeniden üretilebilen DB dosyaları Git dışında kalır.

Yerel bir kuralı ve o kuralla kullanılabilecek beden sorgusunu ayrı ayrı görmek için:

```bash
sqlite3 -readonly kombin-site/bot/engine/ontology/ontology.sqlite "SELECT slot, candidate_type, effective_scope FROM styling_slot_policies WHERE anchor_type = 'Elbise' ORDER BY slot;"
```

```bash
sqlite3 -readonly kombin-site/bot/engine/ontology/ontology.sqlite "SELECT p.groupcode, p.snapshot_price_k, v.size FROM products p JOIN variants v USING (groupcode) WHERE p.product_type = 'Ayakkabı' AND v.size = '38' AND v.snapshot_in_stock = 1 ORDER BY p.snapshot_price_k, p.groupcode LIMIT 5;"
```

İkinci sorgu C motorunun kendisi değildir: sadece anlık görüntüdeki beden adaylarını listeler, kapsam/renk/bütçe veya son doğrulamayı tek başına uygulamaz.

## Kaynak görüntülerinin kontrolü

`modaplus-kombin` ve yerel referans `deploy-1-21` içindeki `catalog.csv`, `catalog.json` ve mağaza `products.json` dosyaları ayrı ayrı bayt düzeyinde aynı çıktı. Hedef repoda `data/catalog/images/` ve `kombin-site/site/public/urunler/` bulunmuyor. Referans repodaki iki yerel dizinde de 20.181 WebP dosyası var; her iki dizinde tüm mağaza görsel yollarının dosya adları bulundu ve WebP başlıkları doğrulandı. Katalog JSON’daki 20.181 `image` alanının tamamı da referans katalog dizinindeki dosya adlarıyla eşleşti. Dosya adı ve biçim başlığı kontrolü, görsel içeriğinin ürünle anlamsal eşleştiğini kanıtlamaz. Görsel kopyalanmadı veya indirilmedi.

## Doğrulama sonuçları

| Kontrol | Sonuç |
|---|---|
| Katalog kapsamı | Katalog JSON/CSV ve mağaza kopyasında ortak 20.181 ürün; 82.724 varyant ve 38 gözlenen ürün tipi. Taksonominin 50 denetiminde 2.510.082 alan/ilişki karşılaştırması, 0 fark. |
| Taksonomi sözlüğü | 38 ham tip 14 elle sınıflanan yuvaya bağlanır. 38 gözlenen tip etiketi ve ayrı işaretlenen 6 elle tanımlanmış, arama başarımı ölçülmemiş eş anlamlı vardır. 34 ham beden 6 beden ailesine ayrılır; `36` tip bağlamı olmadan yorumlanmaz. |
| Ontoloji | 20.181 ürün, 82.724 varyant ve 102 kategori yolu. JSON/CSV/mağaza tutarlılığı DB oluşturulurken doğrulanır; kullanıcı/olay tablosu yok. |
| Aktarılan politika | `Elbise → Ayakkabı + Kolye`, `kadin/yetiskin` pilot kapsamıyla iki kural satırı. Üç tip katalogda bu kapsamda mevcut; çocuk Kolye olmadığı için kural çocuğa genişletilmedi. Gömlek/Jean için eski prompt kuralı bulunmadığından yeni şablon varsayılmadı. |
| SQLite ve testler | İki DB’de de `integrity_check = ok`, `foreign_key_check` boş; Node `v26.13.0` ile 8 taksonomi, 4 ontoloji, 5 entegrasyon testi, toplam **17/17**. Yerel Node 24 çalıştırması yapılmadı. |

Gerçek yerel katalog regresyon örneği: `MP44189` ürün seviyesinde stokta, 36 varyantı stokta değil. `MP48472` için M stokta, XS stokta değil. Bunlar canlı mağaza stok iddiası değil. Katalog dışındaki 1.000 kurgusal profil, 12 demo profili ve 466.451 olay yalnız toplu kapsam/referans denetimine dahil edildi; ham satırlar DB’ye girmedi. Alan, kaynak ve SQL ayrıntıları: [Ontoloji kapsam raporu](ontology/KAPSAM.md).

## Mevcut uygulama testleri

Yeni veri katmanından önce, hedef repoda mağaza testlerinde 34/36, katalog API testlerinde 17/18 başarılıydı. Üç hatanın tamamı eksik görsel dosya/dizininden geldi. Bu çalışma, C’nin kombin motorunu mağazaya bağlamadı; tarayıcı veya canlı katalog API doğrulaması yapılmadı.
