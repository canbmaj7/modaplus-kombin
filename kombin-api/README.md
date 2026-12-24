# modaplus API'si

modaplus mağazasının ürün kataloğu, kullanıcıları ve geçmiş event'leri. Veriyi iki yoldan kullanabilirsiniz: API üzerinden ya da [`../data`](../data/README.md) klasöründeki dosyalardan.

Aynı API ortak sunucuda da çalışır. Adresi ve takım anahtarınızı etkinlikte alacaksınız. Sunucuya ulaşamazsanız bu klasörden kendi bilgisayarınızda açıp devam edin.

## Yerelde açma

Node.js 24 ya da üzeri gerekir (`node --version`). Paket kurulumu yoktur.

    npm start

Adres: `http://localhost:8080/api/v1`. Kontrol: `curl http://localhost:8080/api/v1/health`

Port doluysa: `PORT=8090 npm start`. Testler: `npm test`.

## Ortak sunucudan yerele geçme

Kodunuzda API adresini tek bir ayardan okuyun. Geçiş için yalnızca bu ayar değişir:

    DATA_API_URL=http://localhost:8080/api/v1
    DATA_API_KEY=

## İçindekiler

| Yer | İçerik |
|---|---|
| [`docs/api.md`](docs/api.md) | Uçlar, filtre yazımı, örnekler |
| [`../data/`](../data/README.md) | API'nin okuduğu CSV'ler ve alanların anlamı |
| `src/`, `server.mjs` | API kodu |

Kullanıcılar ve event'ler kurgusaldır; fiyat ve stoklar örnektir. Repoyu herkese açık bir yerde paylaşmayın.
