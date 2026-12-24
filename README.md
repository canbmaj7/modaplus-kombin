# modaplus Kombin Hackathon'u

**Göreviniz:** modaplus mağazasına kendi alışveriş chatbot'unuzu kurup entegre edin. Chatbot, müşterinin baktığı ya da istediği ürüne göre kombin önersin.

Nasıl kuracağınız, hangi yöntemi kullanacağınız ve ne kadar ileri götüreceğiniz size ait.

## Bu repoda ne var?

| Klasör | İçerik |
|---|---|
| [`kombin-site/`](kombin-site/README.md) | modaplus mağazası, hazır sohbet penceresi ve ayar sayfası. İstediğiniz gibi değiştirin |
| [`kombin-api/`](kombin-api/README.md) | Katalog ve kullanıcı API'si |
| [`data/`](data/README.md) | Ürün kataloğu ve görseller (`data/catalog/`), kullanıcılar ve event'ler (`data/users/`) |

Dokümanlar: [chatbot'u siteye bağlama](kombin-site/docs/chatbot.md), [API uçları ve filtreler](kombin-api/docs/api.md), [katalog alanları](data/catalog/README.md), [kullanıcı ve event alanları](data/users/README.md).

## Başlangıç

Node.js 24 ya da üzeri gerekir (`node --version`). Repoyu etkinlikten önce indirin; görseller nedeniyle büyüktür. Diskte yaklaşık 2 GB yer ayırın.

Siteyi açın:

    cd kombin-site
    npm install
    npm run dev

Site `http://localhost:5173` adresinde açılır.

Katalog ve kullanıcı verisi için ortak sunucudaki API'yi kullanın; adresi ve takım anahtarınızı etkinlikte alacaksınız. Sunucuya ulaşamazsanız aynı API'yi ikinci bir terminalde kendi bilgisayarınızda açın:

    cd kombin-api
    npm start

Yerel adres `http://localhost:8080/api/v1` olur. Chatbot'unuzda API adresini tek bir ayardan okuyun ki geçiş kolay olsun.

## Süre ve sunum

- Geliştirme: 12.10 - 17.40
- Sunum ve oylama: 17.40 - 18.40. Takım başına yaklaşık 8 dakika: 4 dakika sunum, 3 dakika jürinin denemesi, 1 dakika geçiş.
- Chatbot'unuzu kendi bilgisayarınızda, sitenin üzerinde çalışır halde gösterin.

## Değerlendirme

- **Kombin kalitesi:** Parçalar birbirine uyuyor mu, stokta mı?
- **Müşteriye uygunluk:** Öneri karşıdaki kişiye uyuyor mu?
- **Yaratıcılık:** Fikri nereye taşıdınız?
- **Site içi deneyim:** Mağazanın içinde doğal ve kullanışlı mı?
- **Teknik sağlamlık ve hız:** Beklenmedik isteklerde de çalışıyor mu?

## Kullanım koşulu

Ürün görselleri yalnızca bu etkinlikte kullanılmak içindir. Repoyu ve görselleri herkese açık bir yerde paylaşmayın. Kullanıcılar ve hareketleri kurgusaldır; fiyat ve stoklar örnektir.
