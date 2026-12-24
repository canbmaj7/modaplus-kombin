# Ürün kataloğu

| Dosya | İçerik |
|---|---|
| `catalog.csv` | 20.181 ürün, 82.724 satır; her satır bir ürünün bir bedeni |
| `catalog.json` | Aynı ürünler; her ürün tek kayıt, bedenleri `sizes` içinde. API'nin verdiği biçimle aynı |
| `images/` | Her ürünün görseli |

CSV'ler UTF-8'dir ve virgülle ayrılır; liste içeren alanlar JSON dizisidir. Geçerli olmayan alanlar boştur. Doğru/yanlış alanları CSV'de `1`/`0`, JSON'da ve API'de `true`/`false` gelir.

## Görseller

CSV'de görselin kendisi değil yolu bulunur. Yolun sonundaki dosya adı `images/` klasöründeki dosyadır:

    /urunler/12998.webp  ->  images/12998.webp

Bu yol sitede de çalışır: site açıkken `http://localhost:5173/urunler/12998.webp`. Bir modele görsel gönderecekseniz adresi değil dosyayı verin; model bilgisayarınızdaki adrese ulaşamaz.

## `catalog.csv` kolonları

Her satır bir ürünün bir bedenidir. Aynı ürünün satırları `groupcode` ile birleşir.

| Kolon | Açıklama |
|---|---|
| `item_id` | Beden düzeyinde kimlik: `MP900026-S` |
| `groupcode` | Ürün kimliği: `MP900026`. Site ve system rule'lar bunu kullanır |
| `name`, `description` | Türkçe ad ve kısa açıklama. Aynı ad birden çok üründe olabilir |
| `brand` | Marka |
| `gender` | `kadin`, `erkek`, `cocuk`, `unisex` |
| `category` | `["Kadın","Elbise"]` |
| `product_type` | Ürün tipi: Elbise, Gömlek, Ayakkabı, Kolye... |
| `color` | Ana renk |
| `size` | Beden ya da numara; bedensiz ürünlerde `Standart` |
| `in_stock`, `stock_count` | Bu bedenin stoğu (`1`/`0` ve adet) |
| `price`, `original_price`, `currency` | Satış fiyatı, indirimsiz fiyat, `TRY` |
| `url` | Sitedeki ürün sayfası |
| `sku`, `product_modified_at` | Stok kodu ve güncelleme zamanı |
| `product_attributes.image` | Ürün görselinin yolu, örneğin `/urunler/12998.webp`. Dosya bu klasörde `images/12998.webp` |
| `product_attributes.season` | `yaz`, `kis`, `mevsimlik`, `tum_sezon`. Ürün tipine göre atanmıştır |
| `product_attributes.discount_rate` | İndirim yüzdesi |
| `product_attributes.age_group` | `yetiskin`, `cocuk` |
| `product_attributes.colors`, `.product_color`, `.product_size` | Renk ve beden bilgisinin Insider özellik biçimi |
| `product_attributes.fabric`, `.material` | Boş |

Stil, kullanım ortamı ve desen için ayrı alan yoktur. Kol, yaka ve desen bilgisi ad ve açıklamada geçebilir; bir kısmı görselden otomatik çıkarıldığı için tek tük hata olabilir.
