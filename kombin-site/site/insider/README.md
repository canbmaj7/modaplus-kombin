# Insider entegrasyonu (Web SDK v2, InsiderQueue)

Veri katmanı `src/insider.js`, sayfa ve sepet bağlantıları `src/store.js` içinde. Kural gövdeleri `system-rules/`.
Sözleşme: [Insider Web SDK Integration Guide](https://academy.insiderone.com/docs/insider-web-sdk-integration-guide).

## Demo modu (varsayılan)

`.env` içinde partner bilgisi yokken `src/insider-demo.js`, `window.Insider` nesnesini sayfada oluşturur ve `system-rules/` gövdelerini çalıştırır. `ins.js` yüklenmez, ağa veri gitmez, çerez bandı çıkmaz.

    Insider.systemRules.call('getCurrentProduct')   // ya da Insider.systemRules.getCurrentProduct()
    Insider.insiderObject

Kampanya, öneri, segment ve log yoktur; `Insider.isDemo === true`. Partner bilgisi girilince bu mod kapanır ve gerçek etiket yüklenir.

## Gerçek hesaba bağlama

1. `.env.example` dosyasını `.env` olarak kopyala; InOne > Settings > Inone Settings > Account Settings'teki Partner Name ve Partner ID'yi yaz, yeniden derle. Değerler boşsa `ins.js` hiç yüklenmez.
2. `system-rules/*.js` gövdelerini InOne'daki aynı adlı kurallara gir. Yalnızca bu kuralları onayla.
3. **`triggerCartButton` kuralını ekleme.** Site `add_to_cart` / `remove_from_cart` eventlerini kendisi gönderiyor; kural sepeti iki kez saydırır.
4. Doğrulama: konsolda `localStorage.setItem('ins-web-sdk-debug-mode','true')`, sayfayı yenile, her sayfada `Insider.insiderObject` ve kuralları kontrol et. Kuyruk hataları bu ayar olmadan konsolda görünmez. Ardından bir test siparişinin sales log'a bir kez düştüğünü doğrula.

## Sayfa → event

Her rota değişiminde sıra: `currency`, `user`, `cart`, sayfa eventi, `init`.

| Sayfa | Event | Kurallar |
|---|---|---|
| Ana sayfa | `home` | isOnMainPage |
| Kategori | `category` (breadcrumb + ilk 50 ürün) | isOnCategoryPage, getCategories |
| Ürün | `product` | isOnProductPage, getCurrentProduct, getProductCategories |
| Sepet | `cart` | isOnCartPage, isOnCouponPage, isCouponCodeApplied†, useCouponButton†, getPaidProducts, getCartCount, getTotalCartAmount |
| Teslimat bilgileri | `other` / `Checkout` | |
| Sipariş onayı | `purchase` (sipariş başına bir kez) | isOnAfterPaymentPage, getOrderId, getPaidProducts |
| Hesabım, yardım | `other` / `Account`, `Info` | |
| Favoriler | `other` / `Wishlist` | isOnWishlistPage* |
| Arama | `other` / `Search` + `custom.search_query` | getSearchKeyWords* |

Her sayfada: isUserLoggedIn, getLang, getLocale, getCurrency.
`†` `custom` şablonundan; kupon alanını sayfadan okur (`#coupon-code`, `#apply-coupon`, `.coupon-applied`). Teslimat adımında da çalışır.
`*` Hazır `insiderObject` şablonu yok, bu site için yazıldı.

- Ürün kimliği her yerde `code` (ör. `MP57061`); ürün feed'inde de aynısı kullanılmalı. Bedenler ayrı ürün sayılmaz, `size` alanıyla gider.
- Sepet toplamına kupon indirimi ve kargo dahildir. Kuponlar `src/kupon.js` içinde; asistandaki kupon listesiyle aynı tutulmalı.
- Giriş demo amaçlıdır (şifresiz, tarayıcıda). Hesabım'dan demo kullanıcı seçilince kimliği `Insider.insiderObject.user.uuid` alanına yazılır (kullanıcı API'sindeki `user_id`). `isUserLoggedIn`, Hesabım'dan giriş yapılınca ya da sipariş verilince `true` döner.
- İndirim sayfasının breadcrumb'ı `["İndirim"]`; ürünlerin taxonomy'sinde bu değer yoktur, kategori bazlı öneride kullanma.
- Gerçek etiket, ziyaretçi çerez bandında "Kabul et" demeden yüklenmez.

Test: `npm test` (kuralları demo modundaki gömülü Insider ile çalıştırır; canlı hesabın yerine geçmez).
