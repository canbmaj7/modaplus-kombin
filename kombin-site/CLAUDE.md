# modaplus sitesi

Hackathon'un mağaza sitesi. Takım buraya kombin öneren bir alışveriş chatbot'u ekliyor. Görev ve değerlendirme ölçütleri: `../README.md`.

- `npm install`, sonra `npm run dev`: site `http://localhost:5173` adresinde açılır. `npm test` denetler. Node 24.
- `site/src/`: Vite ve sade JavaScript, framework yok. `main.js` başlangıç, `store.js` sayfalar ve sepet, `arama.js` arama, `insider.js` Insider veri katmanı.
- `site/insider/`: sitede çalışan Insider system rule'ları ve açıklaması.
- `api/`: sitenin sipariş ve stok bildirimi uçları. Katalog ve kullanıcı verisi burada değildir.
- Katalog, kullanıcı ve event verisi `../kombin-api` klasöründeki API'den gelir; uçlar `../kombin-api/docs/api.md` dosyasında. Adresi `DATA_API_URL`, anahtarı `DATA_API_KEY` ayarından oku.
- Chatbot bağlantısı, istek ve cevap biçimi: `docs/chatbot.md`.
- LLM ve API anahtarları `.env` dosyasında ve yalnızca sunucu kodunda kalmalı; tarayıcı koduna yazma, repoya ekleme.
- `site/public/products.json` büyüktür (20.181 ürün), bütününü okuma. `site/public/urunler/` ürün görselleridir.
