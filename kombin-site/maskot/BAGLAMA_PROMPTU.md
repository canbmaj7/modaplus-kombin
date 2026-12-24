# Görev: 3B maskotu sohbet penceresine bağla

modaplus mağaza sitesinde hazır bir sohbet penceresi ve hazır bir 3B maskot (lila robot, adı Kıvrım) var. İkisi birbirini tanımıyor. Senin işin ikisini bağlamak: maskot sohbette dursun, botun durumuna göre hareket etsin. Maskotu ya da botu yeniden yazma.

Benimle Türkçe konuş. Süre kısıtlı: yeni özellik 16.50'de bitiyor, sunum 17.40'ta. Adımları sırayla yap; her adım tek başına çalışır durumda kalsın.

## Başlamadan

1. Kök klasördeki `CLAUDE.md`, `kombin-site/CLAUDE.md` ve `ekip/` altındaki bütün notları oku, kurallarına uy.
2. `git status` ve `git fetch` çalıştır. Maskot `feat/maskot` dalında; o dalda çalış (`git switch feat/maskot`). Klasörde commit edilmemiş iş varsa önce bana söyle; `git stash`, `git reset --hard`, `git clean`, `git checkout -- .` kullanma.
3. `site/src/maskot.js` ve `site/public/maskot/lila.glb` klasörde yoksa dur ve bana söyle; maskotu kendin yapmaya kalkma.
4. `chat.js`, `asistan.js` ve CSS ekipte 4. kişinin dosyaları. Kod yazmadan önce bana tek mesajda sor: kimin adına çalışıyorsun, 4. kişinin haberi var mı? `origin/main`'de bu dosyalar değiştiyse onu da söyle.
5. `kombin-site` içinde `npm install`.

## Hazır olanlar (yollar `kombin-site/` içinde)

**Maskot, `site/src/maskot.js`.** Değiştirme.

    const m = createMascot(kutu, { mood: "selam" });  // WebGL yoksa hata fırlatır
    await m.ready;                                    // model yüklenemezse reddedilir
    m.setMood("al");                                  // bekle, selam, dusun, al, yerine, alma
    m.setOutfit("#a32d3a");                           // ceket rengi; parametresiz çağrı krem yapar
    m.dispose();

- Kutunun genişlik ve yüksekliği CSS'ten gelmeli. Boyut değişimini, ekranda görünmeyince durmayı ve `prefers-reduced-motion` ayarını maskot kendisi yönetir.
- Hareket kendiliğinden bitmez; `bekle`ye sen döndürürsün.
- Canlı örnek: `http://localhost:5173/maskot.html`.

**Sohbet penceresi, `site/src/chat.js`.** `startChat(products)` içinde `connect`, `newChat`, `ask`, `open`. HTML'i `site/index.html` (`#chat-fab`, `#chat`, `#log`), stili `site/src/style.css` içindeki "Sohbet" bölümü. Pencere 390 × en çok 620 px, mobilde tam ekran.

**Bot, `bot/server.mjs`.** Değiştirme. İstekte `context.stylist_v` değeri `2` ise cevabın sonuna durum işareti ekler:

    [[stil:v2:{"status":"ok","anchor":"MP900026","changed":null,"deltaK":null,"remainingK":null,"scope":null}]]

- `status`: `hello`, `clarify`, `ok`, `no_match`, `error`. `changed`: değiştirilen parçanın kodu ya da `null`.
- Pencere bugün `stylist_v` göndermiyor, bu yüzden işaret hiç gelmiyor.
- `parseReply` bilmediği işaretleri metinden zaten siler; müşteri işareti görmez.
- `context.personalize` gönderme. O, müşterinin geçmişini kullanma izni; ayrı bir karar.

## Yapılacaklar

### 1. Durumu oku
- `chat.js`, `ask` içinde yalnızca `bot.mode === "custom"` iken `context.stylist_v = 2` ekle. Langflow yolu aynı kalsın.
- `asistan.js` içine `parseStil(answer)` ekle: işareti bulup nesneyi, yoksa ya da bozuksa `null` döndürsün. `status` yalnızca yukarıdaki beş değerden biri olabilir. Hata fırlatmasın.

### 2. Bağlayıcı modül: yeni dosya `site/src/maskot-sohbet.js`
- `ruhSec(stil, actions)`: saf fonksiyon, aşağıdaki tabloyu uygular.
- `maskotSahnesi(kutu)`: maskotu yükler; `ruh(ad, ms)`, `ceket(renk)` sunar. `ms` verilirse süre sonunda `bekle`ye döner; yeni çağrı eski zamanlayıcıyı iptal eder.
- `three` büyük: `maskot.js` dosyasını yalnızca `import("./maskot.js")` ile, sohbet ilk açıldığında yükle. Dosyanın başında `three` ya da `maskot.js` import etme.
- Model yüklenmeden gelen son `ruh` ve `ceket` çağrısını sakla, hazır olunca uygula.
- WebGL yoksa ya da model yüklenemezse `dispose` et, kutuyu gizle, sohbet maskotsuz aynen çalışsın. Müşteriye hata gösterme.
- Sayfada tek maskot (tek WebGL bağlamı) olsun; pencere kapanıp açılınca yenisini yaratma.

| Olay | Hareket |
|---|---|
| Pencere açıldı, "Yeni sohbet" | `selam`, 2,5 sn |
| Mesaj gönderildi, cevap bekleniyor | `dusun`, cevap gelene kadar |
| `hello` | `selam`, 2,5 sn |
| `clarify` | `bekle` |
| `ok`, `changed` boş | `al`, 3,5 sn |
| `ok`, `changed` dolu | `yerine`, 3,5 sn |
| `no_match`, `error`, bağlantı ya da ağ hatası | `alma`, 3 sn |
| İşaret yok, cevapta `sepet` düğmesi var | `al`, 3,5 sn |
| İşaret yok, düğme yok | `bekle` |

Hareket cevabı geciktirmesin: metin geldiği an görünsün.

### 3. Yerleşim
- `#chat` içinde, `header` ile `#log` arasına `<div id="chat-maskot" aria-hidden="true"></div>`.
- Yükseklik 180 px; müşteri ilk mesajı yazınca 120 px'e insin ki mesajlara ve ürün kartlarına yer kalsın. "Yeni sohbet" 180 px'e döndürsün. Yükseklik geçişine animasyon koyma.
- `flex: none`, `pointer-events: none`. Ekran yüksekliği 520 px altındaysa gizle (mobil klavye).
- Mevcut renkleri ve stil değişkenlerini kullan; yeni süs, gölge, degrade ekleme.

### 4. Test
- `site/test/maskot-sohbet.test.js`: `ruhSec` tablosunun her satırı, `parseStil` için geçerli, bozuk, eksik ve bilinmeyen durum.
- `kombin-site` içinde aynı anda: `npm test`, `node --test "bot/test-a/*.test.mjs"`, `npm run build`. Şu an 36 mağaza ve 17 bot testi geçiyor; hiçbiri bozulmasın.
- Build çıktısında `three` ana dosyaya girmemiş, ayrı parçada olmalı.

### 5. Vakit kalırsa: ceket rengi
`ok` gelince `changed` ürününün, o boşsa cevapta geçen ve `anchor` olmayan ilk ürünün `color` alanını hex'e çevirip `ceket()` ile uygula. Renkler Türkçe ad ("Siyah", "Lacivert", "Bordo", "Haki"…); en sık 15 rengi eşle, bilinmeyende krem kalsın. "Yeni sohbet" krem yapsın.

## Tarayıcıda dene

Gerçek botun öneri motoru henüz repoda yok; ürün istersen `clarify` ya da `error` döner, `ok` hiç gelmez. Bu yüzden bütün hareketleri sahte motorla dene:

    node maskot/sahte-bot.mjs        # http://localhost:3001/chat

1. `npm run dev` açık değilse aç. `http://localhost:5173/admin.html` sayfasına `http://localhost:3001/chat` yaz, **Kaydet ve Test Et**. Adres `localhost` olmalı; bot başka kaynağı reddeder.
2. Ana sayfada **Asistana Sor**'u aç ve sırayla yaz: `merhaba`, `buna ne yakışır`, `daha ucuz olsun`, `bütçem 1 TL`, `bütçem 2 TL`. Beklenen: `selam`, `al`, `yerine`, `alma`, `alma`; her beklemede `dusun`.
3. Sahte botu kapatıp mesaj at: hata mesajı görünür, maskot `alma` yapar, sohbet kilitlenmez.
4. Pencereyi üç kez kapat aç: sayfada tek `canvas` olmalı.
5. 390 px genişlikte bak: son mesaj, düğmeler ve yazı alanı görünür olmalı.
6. Konsolda hata olmamalı. Bitince ayarı gerçek bota (`http://localhost:3000/chat`) döndür.

Ekran görüntülerine kendin bak; görmediğin şeye "çalışıyor" deme.

## Sınırlar

- Dokunabileceğin dosyalar: `site/src/chat.js`, `site/src/asistan.js`, `site/src/maskot-sohbet.js`, `site/index.html`, `site/src/style.css`, `site/test/maskot-sohbet.test.js`. Başkası gerekirse önce sor.
- Yeni paket kurma. `.env` dosyasına ve anahtarlara dokunma, hiçbirini çıktıya yazma.
- Repo herkese açık. Ben söylemeden commit ve push yapma.

## Bitince

Kısaca yaz: hangi dosyalar değişti, hangi hareketleri tarayıcıda gördün, test sonuçları, eksik kalan. Pencerenin masaüstü ve 390 px ekran görüntüsünü ekle.
