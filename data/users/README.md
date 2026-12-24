# Kullanıcılar ve event'ler

| Dosya | İçerik |
|---|---|
| `users.csv` | 1.000 kurgusal kullanıcı ve attribute'ları |
| `users.json` | Aynı kullanıcılar, JSON olarak |
| `events.csv` | 25 Eylül - 23 Aralık 2026 arasındaki 466.451 event, eskiden yeniye |

CSV'ler UTF-8'dir ve virgülle ayrılır; liste içeren alanlar JSON dizisidir. Geçerli olmayan alanlar boştur. Doğru/yanlış alanları CSV'de `1`/`0`, JSON'da ve API'de `true`/`false` gelir. Saatler Türkiye saatidir (`+03:00`). Event'ler büyük olduğu için yalnızca CSV olarak verilir; JSON biçiminde almak için API'yi kullanın.

## `users.csv` kolonları

Her satır bir kullanıcıdır. Alan adları Insider'ın varsayılan attribute adlarını izler.

| Kolon | Açıklama |
|---|---|
| `user_id` | Kullanıcı kimliği: `u_1001`. Sitede giriş yapan kullanıcının `Insider.insiderObject.user.uuid` değeriyle aynıdır |
| `name`, `surname`, `email` | Kurgusal ad ve e-posta |
| `gender` | `kadin`, `erkek` |
| `birthday`, `age` | Doğum tarihi ve yaş |
| `city`, `country`, `language` | Şehir, `TR`, `tr_TR` |
| `created_at` | Profilin oluşturulma zamanı |
| `email_optin`, `sms_optin`, `whatsapp_optin`, `gdpr_optin` | İletişim ve veri izinleri |
| `device_type` | En çok kullanılan cihaz: `mobile`, `desktop` |
| `last_visit_date` | Son ziyaret |
| `last_visited_product_id`, `last_visited_product_name`, `last_visited_category` | Son bakılan ürün ve kategori |
| `search_query` | Son arama |
| `cart_abandoned`, `cart_items`, `last_abandoned_cart_amount` | Sepette ürün kaldı mı, hangi ürünler, tutarı |
| `last_purchase_date`, `last_purchase_amount`, `last_purchased_product_name` | Son sipariş; birden çok ürün varsa biri |

`u_1001` - `u_1012` sitedeki demo kullanıcılardır.

## `events.csv` kolonları

Her satır bir event'tir. Event adları ve parametreler Insider'ın varsayılan event'lerini izler.

| `event_name` | Ne zaman |
|---|---|
| `homepage_view` | Ana sayfa açıldı |
| `listing_page_view` | Kategori sayfası açıldı (`taxonomy`) |
| `view_search_results` | Arama yapıldı (`search_query`) |
| `product_detail_page_view` | Ürün sayfası açıldı |
| `item_added_to_wishlist`, `item_removed_from_wishlist`, `wishlist_page_view` | Favoriler |
| `item_added_to_cart`, `item_removed_from_cart` | Sepete ekleme, sepetten çıkarma |
| `cart_page_view` | Sepet açıldı; sepetteki her ürün için bir satır |
| `purchase` | Satın alma; siparişteki her ürün için bir satır, `event_group_id` ortak |
| `order_return` | İade; `event_group_id` iade edilen siparişi gösterir |
| `other_page_view` | Yardım ve ödeme sayfaları (`taxonomy`) |

| Kolon | Açıklama |
|---|---|
| `event_id`, `user_id`, `timestamp` | Event kimliği, kullanıcı, zaman (ISO 8601) |
| `session_id` | Ziyaret. İadede boştur |
| `product_id` | Ürün; katalogdaki `groupcode` ile aynı |
| `item_id`, `size` | Beden seçildiyse katalogdaki `item_id` ve beden |
| `name`, `taxonomy` | Ürün adı ve kategori: `Kadın > Elbise` |
| `unit_price`, `unit_sale_price`, `quantity` | İndirimsiz fiyat, satış fiyatı, adet |
| `event_group_id` | Sipariş numarası |
| `search_query` | Aranan metin |
| `source`, `device_type` | Ziyaretin kaynağı ve cihaz |
| `is_gift` | Hediye olarak işaretlendiyse `1` |
| `return_reason` | İade nedeni |
