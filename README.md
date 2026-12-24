# Modi — ModaPlus stil asistanı | Insider One AI Weekend

**Insider One AI Weekend** hackathon'unda dört kişilik ekiple geliştirildi: Ahmet Can Otlu, Hüseyin Emre Gümüş, Sahra Yağmur ve Ömer Balaban.

Modi, ModaPlus mağazasında müşterinin seçtiği parçayı sabit tutup stokta olan tamamlayıcı ürünleri önerir. Bütçe, beden ve renk sınırlarına göre bir kombin kurar; kullanıcı isterse kalan parçaları değiştirmeden yalnızca seçtiği parçaya alternatif bulur.

![Modi elbiseye uygun ayakkabı ve kolye öneriyor, sonra yalnızca ayakkabıyı daha ucuzuyla değiştiriyor](docs/demo/modi.gif)

<table>
  <tr>
    <td width="50%"><img src="docs/demo/urun-sayfasi.png" alt="Elbise sayfasında Modi’ye sor düğmesi ve Modi’nin kombin daveti" /></td>
    <td width="50%"><img src="docs/demo/kombin.png" alt="Askıda elbise, ayakkabı ve kolyeden oluşan kombin; yanında sohbet" /></td>
  </tr>
  <tr>
    <td>Ürün sayfasında Modi’ye sor</td>
    <td>Kombin askıda, tutarı altında</td>
  </tr>
</table>

**[18 saniyelik demoyu izle (MP4)](docs/demo/modi.mp4)** · Kayıt yerel mağazada alındı. Etkinlik ürün fotoğrafları yerine temsili illüstrasyonlar kullanıldı.

## Modi ile neler yapılır?

- **Ürün ara:** “1.000 TL altı, M beden siyah erkek tişört” gibi bir istekle filtrelenmiş ürün kartlarını gör.
- **Kombin kur:** Bir ürünü sabitle; renk, beden ve bütçe sınırlarını söyle. Eksik beden bilgisi varsa Modi sorar.
- **Tek parça değiştir:** “Sadece ayakkabıyı ucuzlat” dediğinde elbise ve kolye yerinde kalır; fiyat farkı ve kalan bütçe gösterilir.
- **Sepete ekle:** Öneriler güncel stok, beden ve fiyatla doğrulanır. Sepet sadece kullanıcı düğmeye bastığında değişir.
- **Fotoğraftan benzer ürün bul:** İsteğe bağlı yerel FashionCLIP modeli ve katalog indeksi gerektirir. Fotoğraf üçüncü taraf bir servise gönderilmez.

## Yerelde çalıştır

**Gereksinim:** Node.js 24 veya üzeri. Ürün görsellerini yalnızca ekip için yetkilendirilmiş kaynaktan edin; [görsel kurulum adımları](ekip/README.md#kurulum) ekip rehberinde.

Proje kökünden, üç ayrı terminalde çalıştır:

```bash
# 1. Katalog API’si · 8080
cd kombin-api && npm start
```

```bash
# 2. Mağaza · 5173
cd kombin-site && npm install && npm run dev
```

```bash
# 3. Modi sohbet API’si · 3000
node kombin-site/bot/engine/taxonomy/build.mjs
node kombin-site/bot/engine/ontology/build.mjs
node kombin-site/bot/server.mjs --local
```

[Mağazayı aç](http://localhost:5173) ve **Modi’ye sor** düğmesine bas. Tarayıcıda eski bir bot kayıtlıysa [/admin.html](http://localhost:5173/admin.html) üzerinden adresi `http://localhost:3000/chat` yap; API anahtarı alanını boş bırak. `--local` modu harici dil modeli çağırmaz. Harici model kullanacaksan [`kombin-site/.env.example`](kombin-site/.env.example) dosyasını örnek al; gerçek anahtarı yalnızca yerel `.env` dosyana yaz.

### Demodaki senaryoyu dene

1. [Elbise sayfasını aç](http://localhost:5173/#/urun/MP10500) ve “Ofis için kombinle. Ek bütçem 2.000 TL, siyah istemiyorum.” yaz.
2. Ayakkabı numarası sorulduğunda `38` yaz.
3. “Sadece ayakkabıyı ucuzlat.” de. Sabit parçaları, yeni fiyatı ve kalan bütçeyi kontrol et; ardından önerileri sepete ekle.

## Kod ve testler

| Parça | Konum |
| --- | --- |
| Mağaza ve sohbet arayüzü | [`kombin-site/site/`](kombin-site/site/) |
| Sohbet API’si, veri katmanı ve kombin motoru | [`kombin-site/bot/`](kombin-site/bot/) |
| Salt okunur katalog ve kullanıcı API’si | [`kombin-api/`](kombin-api/README.md) |
| Veri sözlükleri | [`data/`](data/README.md) |

```bash
(cd kombin-site && npm test)
(cd kombin-site && node --test --test-concurrency=1 'bot/**/*.test.mjs')
(cd kombin-api && npm test)
```

[Görsel arama gereksinimleri](kombin-site/bot/engine/README.md) · [Chat API sözleşmesi](kombin-site/docs/chatbot.md) · [Katalog API uçları](kombin-api/docs/api.md)

## Ekip

| İsim | GitHub |
| --- | --- |
| Ahmet Can Otlu | [@canbmaj7](https://github.com/canbmaj7) |
| Hüseyin Emre Gümüş | [@emregms](https://github.com/emregms) |
| Sahra Yağmur | [@shrygmr](https://github.com/shrygmr) |
| Ömer Balaban | [@balabanom](https://github.com/balabanom) |

> Insider One AI Weekend için geliştirildi. Ürün görselleri yalnızca etkinlik kapsamında kullanılabilir; etkinlik reposunu veya katalog dosyalarını herkese açık paylaşmayın. Kullanıcılar ve hareketleri kurgusaldır; fiyat ve stoklar demo verisidir.
