# Kıvrım — mağazadaki Asistana Sor bağlantısı

Node 24. Depo kökünden, katalog API’si (8080) ve mağaza (5173) zaten çalışıyorsa yalnızca botu başlat:

```bash
node kombin-site/bot/server.mjs --local
```

İlk kurulumda ekip rehberindeki mağaza bağımlılıklarını ve görselleri hazırla. Kombin için eksikse önce `node kombin-site/bot/engine/taxonomy/build.mjs`, sonra `node kombin-site/bot/engine/ontology/build.mjs` çalıştır. Katalog için `kombin-api` içinde `npm start`, mağaza için `kombin-site` içinde `npm run dev` ayrı süreçlerdir. Yerel bot `127.0.0.1:8080/api/v1` üzerindeki anahtarsız yerel katalog API’sini kullanır; `.env` yüklemez, geçmiş profili veya harici dil modeli çağırmaz.

`http://localhost:5173` → **Asistana Sor**. Adres boşsa yerel bağlantı otomatik seçilir. Tarayıcıda önceden farklı bir bot ayarlandıysa ayar korunur; yerel kullanım için `http://localhost:5173/admin.html` üzerinden `http://127.0.0.1:3000/chat` adresini anahtarsız seç.

- **Metin:** “M beden siyah erkek tişört arıyorum, 1000 TL altı”. Türkçe kurallar ve katalog sözcük araması kullanılır; her serbest ifade anlaşılamayabilir.
- **Üründen benzer:** Bir kartı açıp “Buna benzer M beden göster” yaz veya “MP10025 benzerini göster” de.
- **Fotoğraftan benzer:** “fotoğraf yükle” yazıp göndererek dosya seçiciyi aç. Alternatif olarak sohbete yapıştır veya dosyayı sürükle. Yapıştırmadan/bırakmadan önce mesaj alanına “M beden tişört, 500 TL altı” gibi filtreler yazabilirsin. Tek JPG/PNG/WebP, 6 MiB ve 16 megapiksel sınırı. `/chat/image` yüklemeyi bellekte işler; fotoğraf sohbet geçmişine eklenmez.
- **Kombin:** “MP10500 ofis için ek 2.000 TL, ayakkabı 38, siyah istemiyorum”, ardından “Sadece ayakkabıyı ucuzlat”. Kombin pilotu kadın/yetişkin elbisesi + ayakkabı + kolye ile sınırlı; tek ürün araması daha geniştir.

Görsel arama için deponun kardeşi `.kivrim-fashionclip-local` altında `output/embeddings.sqlite` gerekir. Fotoğraflar için ayrıca `.venv/bin/python` (Pillow, PyTorch, Transformers) ve `model/` (yerel FashionCLIP safetensors ve işlemci ayarları) gerekir. Koddan arama model yüklemez. Fotoğrafta tür belirtilmediyse en yakın katalog görselinden kestirilir; yanlış olabilir. Adayların stok ve fiyatı B üzerinden yeniden doğrulanır, stok ayrılmaz. Model, indeks ve görseller Git’e eklenmez.
