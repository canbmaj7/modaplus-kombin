# modaplus API

modaplus mağazasının katalog ve kullanıcı verisini veren salt okunur HTTP API'si. Mağazanın kendisi `../kombin-site` klasöründedir.

- Uçlar ve filtre yazımı: `docs/api.md`. Alanların anlamı: `../data/catalog/README.md` ve `../data/users/README.md`. İstek yazmadan önce bu ikisini oku.
- `npm start` açar (port 8080), `npm test` denetler. Node 24, ek paket yok.
- `src/veri.mjs` CSV'leri okur ve alan tiplerini tanımlar, `src/filtre.mjs` filtre dilini çözer, `src/api.mjs` uçları içerir.
- Veri `../data` klasöründen okunur (`DATA_DIR` ile değişir). `catalog.csv` ve `events.csv` büyüktür; bütününü okuma, API'yi sorgula ya da ilk satırlarına bak.
- Ürün kimliği katalogda `groupcode`, event'lerde `product_id` adıyla geçer; değer aynıdır.
- Uygulamalar API adresini `DATA_API_URL` ayarından okumalı; ortak sunucu ile yerel kopya arasında geçiş böyle yapılır.
