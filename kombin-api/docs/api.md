# API

Adres: `http://localhost:8080/api/v1` ya da size verilen ortak sunucu adresi. İkisi aynı kodu ve aynı veriyi kullanır.

- Ortak sunucuda her isteğe takım anahtarınızı ekleyin: `x-api-key: <anahtar>`. İstekler takım adıyla kaydedilir. Yerelde anahtar gerekmez.
- API salt okunurdur ve CORS açıktır.
- Liste cevabı: `{ "data": [...], "total": 120, "limit": 50, "offset": 0 }`. `limit` en çok 500.
- Hata cevabı: `{ "error": "..." }`. Hatalı ya da bilinmeyen parametre 400, geçersiz anahtar 401, bulunamayan kayıt 404.

## Uçlar

| Uç | Ne verir | Parametreler |
|---|---|---|
| `GET /catalog/products` | Ürünler | `filter`, `q` (arama), `sort`, `fields`, `limit`, `offset` |
| `GET /catalog/products/{groupcode}` | Tek ürün | |
| `GET /catalog/attributes` | Filtrelenebilen ürün alanları | |
| `GET /catalog/attributes/{alan}/values` | Bir alanın değerleri ve ürün sayıları | `limit`, `offset` |
| `GET /users` | Koşula uyan kullanıcılar | `filter`, `event`, `event_filter`, `since`, `until`, `min_count`, `sort`, `fields`, `limit`, `offset` |
| `GET /users/{user_id}/attributes` | Tek kullanıcının attribute'ları | `fields` |
| `GET /users/{user_id}/events` | Tek kullanıcının event'leri, yeniden eskiye | `event_name`, `filter`, `since`, `until`, `limit`, `offset` |
| `GET /users/attributes` | Filtrelenebilen kullanıcı alanları | |
| `GET /users/attributes/{alan}/values` | Bir alanın değerleri ve kullanıcı sayıları | `limit`, `offset` |
| `GET /users/events` | Event adları ve sayıları | |
| `POST /user/profile` | Tek kullanıcının seçilen attribute ve event'leri | JSON gövde |
| `GET /health` | API ayakta mı | |

## Filtre yazımı

    [alan][operatör][değer]

Koşullar `*` ile birleşir ve hepsi sağlanmalıdır. Bir koşulda birden çok değer `||` ile ayrılır, biri yeterlidir. Büyük/küçük harf ve Türkçe karakter farkı önemsizdir.

| Operatör | Anlamı | Örnek |
|---|---|---|
| `=` `!=` | Eşit, eşit değil | `[color][=][Siyah\|\|Gri]` |
| `>` `>=` `<` `<=` | Sayı ve tarih karşılaştırma | `[price][<][1000]` |
| `><` | Sayı aralığı | `[price][><][500:1000]` |
| `~` `!~` | İçerir, içermez | `[name][~][uzun kollu]` |
| `?` | Dolu (`1`) ya da boş (`0`) | `[last_purchase_date][?][1]` |

`size` ürünün bütün bedenlerine, `size_in_stock` yalnızca stoktaki bedenlerine bakar.

Kodda filtreyi her zaman kodlayarak gönderin; `&`, `>` ve Türkçe harfler adreste sorun çıkarır:

```js
const url = `${process.env.DATA_API_URL}/catalog/products?` + new URLSearchParams({
  filter: "[product_type][=][Elbise]*[price][<][1000]*[size_in_stock][=][M]",
  sort: "price:asc",
  limit: 20,
});
const { data } = await (await fetch(url, { headers: { "x-api-key": process.env.DATA_API_KEY ?? "" } })).json();
```

## Örnekler

`curl` ile denerken `-G --data-urlencode` kullanın.

```bash
API=http://localhost:8080/api/v1

# 10 siyah ürün
curl -G $API/catalog/products --data-urlencode "filter=[color][=][Siyah]" -d limit=10

# Renkler ve ürün sayıları
curl $API/catalog/attributes/color/values

# Bir kullanıcının attribute'ları ve son satın almaları
curl $API/users/u_1001/attributes
curl "$API/users/u_1001/events?event_name=purchase&limit=20"

# İzmir'deki 30 yaş üstü kullanıcılar
curl -G $API/users --data-urlencode "filter=[city][=][İzmir]*[age][>][30]"

# 1 Kasım'dan beri elbise alan kullanıcılar
curl -G $API/users -d event=purchase --data-urlencode "event_filter=[product_type][=][Elbise]" -d since=2026-11-01

# En az 5 ürün satın alan kullanıcılar
curl "$API/users?event=purchase&min_count=5"
```

`GET /users` isteğinde `event` verilirse her kullanıcıya `event_count` eklenir. `event` ve `event_name` virgülle birden çok ad alır. `purchase` ürün başına bir satır olduğu için `min_count` ürün sayar, sipariş değil.

`event_filter` ve kullanıcı event'lerindeki `filter`, event parametrelerinin yanında ürünün `product_type`, `brand`, `color` ve `gender` alanlarını da kabul eder.

## `POST /user/profile`

Insider'ın kullanıcı profili API'sine benzer: attribute ve event'leri tek istekte verir. `identifiers` içinde `uuid` (`user_id`) ya da `email` olmalıdır. Diğer alanlar isteğe bağlıdır. Event başına en yeni 500 kayıt gelir.

```bash
curl -X POST $API/user/profile -H "Content-Type: application/json" -d '{
  "identifiers": { "uuid": "u_1001" },
  "attributes": ["city", "age"],
  "events": {
    "start_date": "2026-12-01",
    "wanted": [{ "event_name": "purchase", "params": ["product_id", "name", "unit_sale_price"] }]
  }
}'
```

Cevap: `{ "attributes": { ... }, "events": { "purchase": [ ... ] } }`
