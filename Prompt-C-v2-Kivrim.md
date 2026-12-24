# C · Kıvrım’ın kombin, tek değişim ve bütçe motoru

Claude'a bu dosyayı `Prompt-C.md` ve `ModaPlus-Plan-v2-Kivrim.md` ile birlikte ver. Eski prompttaki ortak JSON/fixture ve `recommend(input,data)` korunur; çelişkide v2 geçerli. Geliştirme onayı verilmediyse yalnız plan bildir. Dal `feat/engine`; push/merge yok. Sadece `kombin-site/bot/engine/`. Sahte `search/byCodes` ile başla. Node 24, ek paket yok. Doğrudan ağ ve oturum yok.

## 165 dk teslim

1. **35 dk · Sabit ürün ve tipler.** Açık kod/arama veya @cart, ardından sayfa ürünü. Elbise → Ayakkabı + Kolye; gömlek/jean için v1 tipleri. B gerçek tip değerini verince kontrol et. Belirsiz sepet ve desteklenmeyen türde tek soru, ikinci ürün uydurma.
2. **50 dk · Zorunlu filtreler.** TL → kuruş, 0 geçerli. Yasak renk, bütçe, stoklu istenen beden, eşsiz kod ve hedef grup. En fazla 12×12 çift; bütçe için en ucuz seçenekleri koru. Son seçim byCodes fresh ile kontrol edilir. Stok değişirse yedek dene veya no_match; sepet etiketi üretme.
3. **45 dk · Keep & Swap.** 40 palet / 30 ortam / 20 profil / 10 mevsim. Profil yokken bağlam, yetersiz kanıtta profil iddiası yok. Tek parça değiştirmede elbise ve diğer tamamlayıcı kod/beden aynı. Cheaper negatif delta gerektirir. Eski kısıtları kaldırma, C fiyatları tahmin etmez. No_match: “Taranan seçeneklerde bu sınırlarla uygun aday bulamadım.” İzinli Pivot, koşulu otomatik gevşetmek yerine soru döndürür.
4. **35 dk · Deterministik test.** 1 kuruş aşım; aynı kod; yanlış beden; fiyat/stoğun taze kontrolde değişmesi; profilin açık renkle çelişmesi; 0 bütçe; değişmeyen ürünler. Ortak fixture: 165000 → 135000 kuruş `extraK`, 285000 `totalK`, −30000 `deltaK`; 200000 ek limit ile 65000 kalan. Kapsam all olunca aynı çift geçmez.

## Ortak sözleşme ve sınırlar

Input/Result v1 değişmez: `status,anchor,items,extraK,totalK,deltaK,question`. 200 sonucu A Türkçe `reply` şablonuna çevirir. D `context.stylist_v:2, personalize:boolean` ekler; A yalnız v2’ye `[[stil:v2:<JSON>]]` ekler. Altı alan `status,anchor,changed,deltaK,remainingK,scope`. Kalan bütçe ve değişen kodu A v1 geçmiş ve Result’tan türetir. C animasyon veya etiket üretmez. Sebepler gerçek katalog/kanıtla desteklenmeli, malzeme ve desen kesinliği uydurma.

## Kabul ve kesme

Tek değişim her mutlu yolda diğer slotu korur. Aynı girdiler aynı sonuç; taze stok/beden/bütçe kontrolü yoksa başarı yok. 15.10’da gecikiyorsa önce Elbise + iki tamamlayıcı, temel palet ve ucuz/tek değişim; geniş tip haritasını ve P1 ortam varyasyonunu çıkar. Kısıt testlerini çıkarma. B ve A ile bir gerçek tur doğrula. Değişen dosyaları ve gerçekten koşulan testleri raporla.
