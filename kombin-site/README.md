# modaplus sitesi

Görev, süre ve değerlendirme: [ana README](../README.md).

## Başlangıç

Node.js 24 ya da üzeri gerekir (`node --version`).

    npm install
    npm run dev

Site `http://localhost:5173` adresinde açılır. Testler: `npm test`.

Katalog, kullanıcı ve event verisi buradan değil, [`kombin-api`](../kombin-api/README.md) klasöründeki API'den gelir.

LLM anahtarınız ve API adresi için `.env.example` dosyasını `.env` adıyla kopyalayın; bu ayarları kendi chatbot sunucunuz okur. Anahtarı yalnızca sunucu tarafında kullanın: tarayıcı koduna yazılan anahtarı siteyi açan herkes görebilir.

## Klasörler

| Klasör | İçerik |
|---|---|
| `site/` | modaplus mağazası (Vite, sade JavaScript); istediğiniz gibi değiştirin |
| `site/insider/` | Sitede çalışan Insider system rule'ları ve açıklaması |
| `api/` | Sitenin sipariş uçları (Node, ek paket yok) |
| `docs/` | [Chatbot bağlantısı](docs/chatbot.md) |

Sitede hazır bir sohbet penceresi var. Kendi chatbot sunucunuzun adresini `/admin.html` sayfasına yazarak bağlayabilir ya da kendi arayüzünüzü kurabilirsiniz.

Hesabım sayfasından bir demo kullanıcıyla giriş yapabilirsiniz.

Sayfadaki bilgiye tarayıcı konsolundan da ulaşabilirsiniz:

    Insider.systemRules.call("getCurrentProduct")
    Insider.insiderObject
