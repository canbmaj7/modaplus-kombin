# Takım rehberi

**Fikir, "Dolabım":** müşterinin eskiden aldıklarını bilen stilist. Eldeki parçayı 1-3 yeni ürünle tamamlar.

## Kurulum

Node.js 24 ya da üzeri gerekir.

    gh repo clone canbmaj7/modaplus-kombin
    cd modaplus-kombin/kombin-site
    npm install
    cp .env.example .env

Ürün görselleri `git pull` yavaşlamasın diye kodun içinde değil, Releases bölümünde (yaklaşık 600 MB, bir kez indirilir). `modaplus-kombin` klasöründe:

    gh release download gorseller -p gorseller.zip
    unzip -q gorseller.zip -d data/catalog
    cp -r data/catalog/images kombin-site/site/public/urunler

Etkinlik reposu (`deploy-1-21`) sende varsa indirmeden oradan kopyala: `data/catalog/images` ve `kombin-site/site/public/urunler`.

`.env` içine `LLM_API_KEY` (kendi key'in) ve `DATA_API_URL=http://localhost:8080/api/v1` yaz.

İki ayrı terminalde:

    cd kombin-api && npm start
    cd kombin-site && npm run dev

Bot 3000 portunda çalışır. `http://localhost:5173/admin.html` sayfasına `http://localhost:3000` yazılır.

LLM: `POST https://claude.aiweekend.net/v1/messages`, `Authorization: Bearer <key>`, `anthropic-version: 2023-06-01`. Modeller: `claude-sonnet-sol`, `claude-opus-astra`.

## İş bölümü

Herkes yalnızca kendi dosyasına dokunur.

| Kişi | İş | Dosyalar |
|---|---|---|
| 1 - Can | Sohbet sunucusu, LLM, birleştirme | `kombin-site/bot/server.mjs`, `kombin-site/bot/llm.mjs` |
| 2 - ? | Aday seçimi, uyum kuralları, stok kontrolü, yedek kombin | `kombin-site/bot/kombin.mjs` |
| 3 - ? | Dolap, beden, hediye modu; sonra test ve sunum | `kombin-site/bot/musteri.mjs` |
| 4 - ? | Kombin kartı ve sepet düğmeleri | `kombin-site/site/src/chat.js`, `asistan.js`, CSS |

## Ortak arayüz

    musteriGetir(user_id)       -> { cinsiyet, yas, bedenler, dolap, sonBakilanlar }
    adaylar(istek, musteri)     -> [urun]
    kontrolEt(kombin)           -> { gecerli, sorunlar }
    yedekKombin(istek, musteri) -> { parcalar: [{ kod, beden }], neden }

    istek = { ortam, butce, renk, kime, parca }

Veri okuyan fonksiyonlar `async` olur. `urun`, API'nin verdiği ürün kaydıdır. Karta giden işaret: `[[kombin:KOD:BEDEN,KOD:BEDEN]]`.

Herkes önce sahte veri döndüren halini push eder; kimse kimseyi beklemez.

- Aday ürün stokta olmalı; beden, cinsiyet, yaş grubu, mevsim ve bütçeye uymalı.
- Hediyeler (`is_gift`) ve iadeler (`order_return`) dolaba ve bedene sayılmaz.
- LLM yalnızca aday listesinden seçer. Hata verir ya da 8 saniyeyi aşarsa `yedekKombin` döner.

## Saatler

| Saat | Hedef |
|---|---|
| 14.30 | İlk birleştirme, sahte veriyle uçtan uca |
| 15.30 | Gerçek, stoklu kombin |
| 16.30 | Dolap, hediye modu ve kombin kartı bir arada |
| 16.50 | Yeni özellik biter, zor sorularla test |
| 17.20 | Sunum provası ve yedek video |
| 17.40 | Sunumlar |

## Notlar

Herkesin kendi dosyası var: `ekip/<isim>.md`. Yalnızca kendi dosyana yaz, işe başlarken hepsini oku.

Bu repo herkese açık: key'i koda, notlara ya da commit'e yazma. Ürün görselleri yalnızca etkinlikte kullanılabilir.
