# ModaPlus — Kıvrım

**Bir parça sabit; gerisini beraber kıvıralım.**  
Ekip karar belgesi · v2 · Uygulama değil, geliştirme planı

## 1. Karar: Maskot kullanıcının kontrolünü görünür kılsın

Mağazanın köşesinde davet eden, tıklanınca konuşan bir stil arkadaşı. Kıvrım açık ürünü tanır, neyi koruduğunu söyler, bütçeyi netleştirir ve yalnız izin verilen parçayı değiştirir. Animasyon bir durum göstergesidir; başarı kararı vermez. İlk ekranda sohbet kendiliğinden açılmaz, ses çalmaz. “Bunu kombinle” kısayolu normal sohbet isteği gönderir.

| Karakter | Tasarım ve hareket | Kişilik, örnek replik | Üretim / risk |
|---|---|---|---|
| **Kıvrım** | Uçları farklı iki renkte, yüzü orta kıvrımında olan kurdele; mercan, mürdüm, krem. Bir uç sabit kalırken öbürü kıvrılır. | Sakin, pratik ve hafif nükteli. “Elbise yerinde. Ayakkabıyı değiştirelim.” | **Seçim.** Az sayıda SVG parçası; hareket, Keep & Swap’ı anlatıyor. |
| **İlmekçe** | Tek çizgiden yuvarlak bir ip yumağı, üç kısa dikiş izi; petrol, kayısı, kemik. Düşünürken bir ilmek ekler. | Sabırlı, açıklayıcı. “Renkleri birbirine bağlayan parça şu.” | Kolay; küçük ekranda çizgiler ve yüz birbirine karışabilir. |
| **Pikoza** | Kesik köşeli renk numunesi, üzerinde iki asimetrik göz; safran, koyu mavi, açık gri. Karar verirken iki örnek yüzey arasında döner. | Enerjik ama kısa konuşur. “İki ton fazla mı? Birini sadeleştireyim.” | Kolay–orta; numune kimliği güçlü ama sabit/değişen parça metaforu daha zayıf. |

**Kıvrım’ın sesi:** Türkçe, sen dili, en fazla iki kısa cümleyle başla. “Kesin sana yakışır”, beden yorumu, satın alma baskısı veya kişilik çıkarımı yapma. Yalnız doğrulanan fiyat/beden ve kanıtlı tercih hakkında konuş. Bir sorun varsa tek soru sor. Profil verisiyle persona üretme; A’nın deterministik Türkçe yanıt şablonu hem model açık hem kapalı aynı sesi verir. Modelin görevi niyet çıkarmak, karakter repliği veya sepet işlemi üretmek değil.

## 2. Özellik seçimleri

Tahminler net ek uygulama süresidir; aynı altyapıyı paylaşır, toplanarak takvime eklenmez. Etki/fayda/özgünlük ekip tahmini, resmî jüri puanı değil.

| Özellik | Etki / fayda / özgünlük | Ek süre / risk | Sıra |
|---|---|---|---|
| Keep & Swap | Yüksek / yüksek / yüksek | v1 çekirdeği; durum izolasyonu | **MVP** |
| Budget Challenge | Yüksek / yüksek / orta | v1 bütçe; ayrı oyun modu yok | **MVP** |
| Smart Styling | Orta / yüksek / orta | v1 gerekçe; kısa şablon | **MVP** |
| Kıvrım + durumlar | Yüksek / orta / yüksek | D için 45–60 dk; sonuca bağlanır | **MVP**, statik yedek |
| **Kalan Pay + Sabit İzi** | Yüksek / yüksek / yüksek | D için 15–20 dk; veri yeniden hesaplanmaz | **İlk P1** |
| Savings Celebration | Orta / orta / orta | 8–12 dk; yanlış başarı riski | MVP’de bir kısa tepki; zengin efekt yok |
| Mood to Outfit | Orta / orta / orta | 10–15 dk; belirsiz ruh hâli | P1: yalnız “ofis / gündelik / davet” gibi açık ortam. Psikolojik çıkarım yok. |
| Style DNA | Yüksek / orta / orta | 20–30 dk; az kanıttan fazla yorum riski | P1 adayı: izinli **Stil İpucu**, en fazla iki renk. MVP’de gerekçede kanıt; profil ekranı yok. |
| Style Duel | Yüksek / orta / orta | 45–60 dk; iki stok doğrulaması, seçim akışı ve yeni sözleşme | P2, bu sprintte başlatma |
| Canlı sesli giriş/yanıt | Orta / orta / düşük | Tarayıcı ve izin farkları; demo riski | P2, plana dahil değil |

**Kalan Pay + Sabit İzi:** Son başarılı turda Kıvrım “Kolye ve elbise sabit” der; kartlar bu kodlara göre işaretlenir. Kalan pay = aynı kapsamda doğrulanmış limit − tutar. Örneğin 2.000 TL ek bütçede 1.350 TL’lik yeni parçalar için 650 TL kalır. İndirimi önceki turla karşılaştır: 300 TL tasarruf, 650 TL kalan pay; aynı şey değiller. **İzinli Pivot:** Hiç aday yoksa tek kontrollü teklif: “Siyah hariç kalsın. Ek bütçe sınırını değiştirmek ister misin?” Kullanıcı kabul etmeden gevşetme. Bu, ek öneri motoru değil; MVP hata konuşmasıdır.

## 3. Repo ile uyumlu v2 sözleşmesi

**Akış:** Vite mağaza → `POST /chat` (port 3000) → A niyet ve oturum → B katalog/profil + C kombin → `reply` → D kartlar ve opsiyonel maskot. Katalog API’si salt okunur; `DATA_API_URL` ve `DATA_API_KEY` sadece sunucuda. `kombin-api`, `store.js`, `asistan.js`, `baglanti.js`, `main.js` ve Vite ayarları değişmez. `baglanti.js` JSON’dan yalnız `reply` taşır; üst seviye yeni yanıt alanları eklemeyin.

**İstek:** `POST /chat` v1 korunur + isteğe bağlı `context.stylist_v:2` ve `context.personalize:boolean`. D her turda ikisini gönderir; A sürümü tam sayı 2 olarak doğrular. `personalize === true` ve giriş yapılmışsa B, `gdpr_optin` açıkken geçmişten sinyal çıkarabilir. Alan yoksa/yanlışsa tarihçe kapalı; misafirde açma. Tarayıcıdaki demo kullanıcı kimliği gerçek güvenlik sınırı değildir; üretimde kimlik sunucuda doğrulanmadan gerçek profil kullanmayın. Tercih anahtarı kapatılınca yeni session_id; görünür geçmiş ve geç yanıtlar sıfırlanır. Diyalog bağlamı ile geçmiş verisi izni ayrıdır.

```json
{"message":"Ayakkabıyı daha ucuza değiştir.","session_id":"test-01","user_id":"u_1001","context":{"page":"ürün","product":"MP990001","cart":[],"stylist_v":2,"personalize":true}}
```

**Yanıt:** HTTP 200 ve `{ "reply": "…" }` aynı. Yalnız `stylist_v:2` isteyen ve geçerli mağaza botuna bağlı istemciye, `reply` son satırında bir adet `[[stil:v2:<JSON NESNESİ>]]` eklenir. JSON tek satır ve yalnız aşağıdaki değerlerden oluşur. `style-meta` ayrı ürün/işlem kanalı değildir. D en sondaki kontrol satırını önce ayırıp sonra kalan metni `parseReply` ve `addCards`’a gönderir. Yoksa/bozuksa/gövdeyle uyuşmuyorsa metin ve mevcut kartlar çalışır; pozitif animasyon ve bütçe rozeti yok. Ayrılabilen fakat geçersiz son `[[stil:` satırı kullanıcıya gösterilmez. Üretici tek, tüketici tek; metin/LLM gelen kontrol işaretleri A tarafından ayıklanır. Eski site işaret pazarlığı yapmaz ve düz v1 cevabı alır.

**Meta şeması — tüm alanlar zorunlu:**

| Alan | Tür ve anlam |
|---|---|
| `status` | `ok`, `clarify`, `no_match`, `error` veya `hello`. `error` beklenen veri kesintisi; geçersiz HTTP de D’de error. |
| `anchor` | Başarıda `^MP[0-9]+$`; aksi halde `null`. |
| `changed` | Başarıdaki tek parça takipte yeni ürün kodu; ilk tur veya başarısızlık `null`. |
| `deltaK` | Takipte yeni ek tutar − eski ek tutar, işaretli güvenli tam sayı kuruş; yoksa `null`. Negatif fakat `changed=null` ise kutlama yok. |
| `remainingK` | Başarı + açık bütçede `limit − (scope=extra ? extraK : totalK)`; negatif olamaz. Diğer durum `null`. |
| `scope` | `extra` veya `all` yalnız `remainingK` varsa; yoksa `null`. |

D ürün kodlarının görünür yanıtın kart kodları içinde ve yerel sözlükte olduğunu, enum/tip/sayı/null koşullarını doğrular. D yalnız A’nın ok + changed + deltaK<0 sinyalinde tasarruf kutlar; metin ya da emoji aramaz. Diğer `ok` normal sakin başarı, `no_match` sorun açıklaması, `clarify` kullanıcı girdisi bekleme. Metindeki fiyatlar tek otorite değil: A doğrulanmış C sonucundan hem metni hem meta değerini aynı anda üretir. Sepete ekleme yine ayrı mevcut düğme ve kullanıcı onayıyla.

**Ortak kabul örneği (sentetik, canlı mağaza kanıtı değildir):** MP990001 1.500 TL elbise; MP990002 38 numara ayakkabı 1.200 TL; MP990003 kolye 450 TL; MP990004 38 numara alternatif 900 TL. 2.000 TL ek limitte ek tutar 1.650 → 1.350 TL, toplam 3.150 → 2.850 TL, delta −30.000 kuruş, kalan 65.000 kuruş. 2.000 TL her şey dahil için bu çift geçmez.

```json
{"reply":"MP990001 ve MP990003 sabit. MP990004 ile ek tutar 1.350 TL, tasarruf 300 TL. [[sepet:MP990004:38]]\n[[stil:v2:{\"status\":\"ok\",\"anchor\":\"MP990001\",\"changed\":\"MP990004\",\"deltaK\":-30000,\"remainingK\":65000,\"scope\":\"extra\"}]]"}
```

## 4. Durumlar ve erişilebilirlik

| Durum | Tek geçiş kaynağı | Görsel / ekran metni |
|---|---|---|
| idle | Kapalı veya açık ama bekleyen işlem yok | Statik yuvarlak avatar; beklerken döngü yok. |
| greeting | Kullanıcının ilk açışı | Bir kez uç hareketi; “Bir parçayla başlayalım mı?” |
| listening | Girdi odakta veya `clarify`; ses yoksa mikrofon kapalı | Hafif öne eğilme. “Yazabilirsin”; mikrofon simgesi gösterme. |
| thinking | İstek gönderildi | İki ucun kıvrılması; metin “Kataloğu kontrol ediyorum.” Ayrı sahte işleme aşaması yok. |
| speaking | Yanıt ekrana işlendi | Kısa yüz tepkisi; metin beklemeden görünür. |
| happy | Doğrulanmış `ok`; yalnız negatif farkta tasarruf tepkisi | Bir defalık kıvrım, sonra idle. Bütçe yoksa tasarruf yok. |
| error | Ağ/HTTP, geçerli meta error veya no_match | Statik uyarı, tek yeniden deneme ya da kısıt sorusu. |

**Senkronda:** Tek `requestId` ve `sessionGeneration`; eski response/timer yok sayılır. Reset, hesap değişimi, izin anahtarı ve kapatma animasyonu iptal eder. Kapalı panel ses oynatmaz. Kısa 250–500 ms tepkiler; kullanıcı yeni girdi girince öncelik dinlemeye geçer. `prefers-reduced-motion` animasyonu kaldırır; durumu metin/ikon taşır. `aria-live=polite` yalnız anlamlı durumlarda; SVG dekoratif, kontroller klavyeli, 390 px ve 44 px dokunma hedefi. Kapat ve “Maskotu gizle” ayrı; maskot gizliyken “Asistana Sor” metinle kalır. Sahte bekleme ekleme. Node 24, sade JS, SVG ve CSS yeterli; canvas/3D, framework, CDN ve ses dosyası yok.

**Ses kararı:** MVP metin + sessiz animasyon. Sonradan gerçekten istenirse Türkçe sesli giriş ve yanıt için ayrı izin/opt-in, durdur/sustur ve metin eşdeğeri planlanır. Kullanıcıdan ses istenirse varsayılan Sound eklentisi; eklenti yoksa ses eklenmez. Bu sürüm ses desteği göstermez, mikrofon istemez veya ses üretmez.

## 5. Dört iş paketi ve kesme kuralı

Dosyalar `kombin-site/` köküne göre. Bunlar önerilen çalışma yolları; kod eklenmedi. Önce özelliğin kendi testinde fixture; sahte servis canlı sunumda yok.

| Kişi / dal | Birincil iş (165 dk başlangıçtan itibaren) | Sahiplik ve teslim | Kabul |
|---|---|---|---|
| A · `feat/chat` | 35 HTTP, 45 niyet, 40 oturum/izin, 45 persona+meta/test | `bot/{server,intent,session,reply}.mjs`, `bot/test-a/`; D’ye reply, B/C enjekte edilebilir | Merhaba anahtarsız; v1’de işaret yok; model zaman aşımı, sıfır TL, oturum izolasyonu, kötü meta/işaret, başarısızlık eski başarıyı ezmez |
| B · `feat/data` | 40 API, 40 katalog, 55 profil, 30 fixture ve gerçek demo doğrulaması | `bot/data/`; `getProfile`, `byCodes`, `search`; A’ya izinli sinyal, C’ye varyant | Kapalı izin → event isteği yok; hediye/iade, kanıtsız tercih, tükenmiş 38 ve ağ/404 ayrımı |
| C · `feat/engine` | 35 şablon, 50 kısıt/taze kontrol, 45 tek değişim, 35 test | `bot/engine/`; `recommend` ve saf test; B’nin işlevleri üzerinden | Aynı sabitler, 0 aşım, iki gerçek stoklu tamamlayıcı, fiyat farkı ve beden doğrulaması, taze veri hatasında aksiyon yok |
| D · `feat/site` | 35 hazır akış ve mock, 35 meta-girdi ve kart, 60 SVG/FSM/CSS, 35 erişilebilirlik/test | `site/src/chat.js`, `site/src/stylist/{mascot.js,mascot.css,meta.js}`, `site/test/stylist.test.js` | 390 px, klavye, azaltılmış hareket, hesap/izin/reset, geç yanıt, v1 fallback, yanlış kutlama yok |

**A ve D** birer mock HTTP gövdesini paylaşır; A, D’nin SVG’ine dokunmaz. **B ve C** aynı dört ürünü kullanır; C HTTP yazmaz. A↔D ve B↔C incelemesi. Özel `integration`; B → C → A → D squash. Katalog, görseller ve anahtarlar herkese açılmaz. Son çalışan sürümü etiketle. UI bozulursa D PR’ını geri al; A’nın v1 cevabı değişmez. B gecikirse geçmiş kapalı bağlamsal; ortak API kesilirse yerel 8080. C gecikirse tek Elbise şablonu ve basit puan; stok/bütçe asla düşmez. Model çalışmazsa Türkçe yerel ayrıştırıcı ve aynı persona şablonu.

## 6. Zaman çizelgesi — kalan süre bilinmediği için iki rota

**Tam oturum (330 dk):** 12.10–12.25 sözleşmeyi kilitle; 12.25–15.10 bağımsız paketler; 15.10–15.50 dikey entegrasyon; 15.50–16.25 arıza ve mobil test; 16.25–16.45 yalnız Kalan Pay/Sabit İzi, P0 yeşilse; 16.45–17.05 dondurma/temiz başlatma; 17.05–17.25 iki tam prova; 17.25–17.40 prova notları ve güvenlik payı. 15.50’de bir stoklu kombin, bir tek değişim ve bir gerçek sepet onayı yoksa P1 ve animasyon ayrıntıları kesilir.

**Geç başlama:** Önce ekip çalışan v1’i canlı doğrular. ≥120 dk ve v1 yeşilse: 15 dk sözleşme + 45 dk karakter/işaret (paralel) + 25 dk entegrasyon + 20 dk prova + 15 dk yedek. 60–119 dk veya v1 kırılgansa SVG statik avatar + yerel greeting/thinking/speaking; tasarruf sadece metin, yeni meta ancak tamamen geçtiyse. <60 dk ise v1 güvenilirliği, ad ve statik avatar; minimum 20 dk prova/teslim. Takvimdeki saati gerçek kalan süreyle kontrol edin; yeni özelliği başlatıp sonra demo hazırlığı sıkıştırmayın.

## 7. Dört dakika + üç dakika canlı jüri denemesi

| Zaman | Ekranda ve sahnede |
|---|---|
| 0:00–0:25 · D | Ürün sayfasını aç. “Kıvrım açık ürünü biliyor ama siz çağırmadan söze girmiyor.” FAB’a bas; karşılama. |
| 0:25–1:15 · C | “Buna ofis için 2.000 TL’ye kadar ek parça, siyah olmasın. Ayakkabı 38.” Sadece provada API’yle doğrulanmış ürün/bütçe kullan. Kıvrım gerçek çağrıda düşünür; kartlar ve gerekçeler gelir. |
| 1:15–1:55 · B | Kanıtlı profil sinyaliyle seçimi göster ve “Geçmişi kullan” anahtarı kapalı ikinci oturumla kıyasla. Fark kanıtlanmadıysa geçmiş iddiası değil, izin ve bağlamın nasıl çalıştığını göster. |
| 1:55–2:50 · A | “Sadece ayakkabıyı daha ucuza değiştir.” İki sabit parçayı ve doğrulanmış tasarrufu göster. Kısa Kıvrım tepkisi; 38 doğrulandıysa kullanıcı onayıyla sepete. Gerçek sipariş yok. |
| 2:50–3:30 · C | “Ek bütçe 1 TL.” Kullanıcıdan onay almadan gevşetilmediğini göster. “Karakter anlatıyor, doğruluğu katalog belirliyor.” |
| 3:30–4:00 · D | Jüriye yeni sohbet: “Ürünü siz seçin. Kıvrım’a neyi koruyacağını söyleyin.” |

Jüri 0–1 dk kendi ürünü/ortamı; 1–2 dk beden ve yasak renk; 2–3 dk tek parça değişimi ve sepet. Yerel API, hazır doğrulanmış ürün sekmesi, azaltılmış hareket ve model kapalı prova. Depolanmış bir sonucu canlıymış gibi sunmayın.

## 8. Son kontrol ve kaynaklar

- 200/v1, v2, bozuk işaret, auth/veri hatası, misafir, veri izni açık/kapalı, hesap değişimi, geç response, numarasız ve stok dışı beden, 1 kuruş aşım, sabit ürün/tek değişim, 390 px, sessiz ve azaltılmış hareket. En az bir gerçek testte API ve mağaza kart fiyatını karşılaştır. 10 sıcak istekte hedef medyan ≤2,5 s ve en yavaş ≤5 s; ölçmeden iddia etme.
- Dört yeni prompt, ilgili eski promptun v1 temeliyle birlikte okunur. **Çatışmada v2 öncelikli**; her eski prompttaki ortak katalog fixture ve `recommend` tipleri aynen geçerli. A ve D v2 meta örneğini aynı kabul testine bağlar.
- [Yarışma README](https://github.com/AI-Weekend/deploy-1-21/blob/main/README.md) · [Chatbot bağlantısı](https://github.com/AI-Weekend/deploy-1-21/blob/main/kombin-site/docs/chatbot.md) · [sendCustom](https://github.com/AI-Weekend/deploy-1-21/blob/main/kombin-site/site/src/baglanti.js) · [Chat ve kartlar](https://github.com/AI-Weekend/deploy-1-21/blob/main/kombin-site/site/src/chat.js) · [Veri API’si](https://github.com/AI-Weekend/deploy-1-21/blob/main/kombin-api/docs/api.md) · [Kullanıcı olayları](https://github.com/AI-Weekend/deploy-1-21/blob/main/data/users/README.md).
