# Chatbot bağlantısı

Sitede hazır bir sohbet penceresi ("Asistana Sor") ve onu chatbot'unuza bağlayan bir ayar sayfası var: `http://localhost:5173/admin.html`. İsterseniz bunu kullanın, isterseniz kendi arayüzünüzü yazın.

## Hazır pencereyi kullanma

1. Mesajlara cevap veren bir sunucu yazın.
2. `/admin.html` sayfasına adresini, varsa anahtarını girin.
3. **Kaydet ve Test Et**: sunucunuza "Merhaba" gider, cevap gelirse ayar kaydedilir.

Ayar yalnızca o tarayıcıda saklanır. Buraya LLM anahtarınızı değil, varsa kendi sunucunuzun anahtarını yazın; LLM anahtarı sunucunuzda kalmalı.

### İstek

`POST <adresiniz>`; anahtar girdiyseniz `Authorization: Bearer <anahtar>` başlığıyla.

```json
{
  "message": "Buna ne yakışır?",
  "session_id": "5c1b…",
  "user_id": "u_1001",
  "context": {
    "page": "ürün",
    "product": "MP900026",
    "cart": [{ "code": "MP12998", "qty": 1, "size": "28" }],
    "total": 999.99,
    "coupon": "YILSONU20"
  }
}
```

`user_id` giriş yapılmadıysa `null` olur. `context` içinde yalnızca o sayfada geçerli alanlar gelir; kategori sayfasında `categories` de vardır.

### Cevap

- JSON: `{ "reply": "..." }`
- ya da düz metin (`text/plain`); parça parça gönderirseniz pencerede akarak görünür.

Cevapta ürün kodu (`MP900026`) geçerse altına ürün kartı eklenir. Düğme eklemek için cevaba şu işaretleri yazın; müşteri basmadan hiçbiri çalışmaz:

| İşaret | Düğme |
|---|---|
| `[[sepet:MP900026:S]]` | Bu bedeni sepete ekle |
| `[[kupon:YILSONU20]]` | Kuponu uygula |
| `[[sayfa:sepet]]` | Sayfaya git: `sepet`, `odeme`, `favoriler`, `hesabim`, `siparis-takip`, `bilgi/teslimat`, `bilgi/iade` |

### En küçük sunucu

```js
import { createServer } from "node:http";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" };
createServer(async (req, res) => {
  if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
  let body = "";
  for await (const chunk of req) body += chunk;
  const { message, user_id, context } = JSON.parse(body);
  res.writeHead(200, { ...cors, "Content-Type": "application/json" });
  res.end(JSON.stringify({ reply: `"${message}" mesajını aldım.` }));
}).listen(3000);
```

Site ve sunucunuz farklı portlarda çalıştığı için CORS başlıkları gereklidir.

## Langflow

Adres bir Langflow flow'una aitse (`/flow/`, `/playground/`, `/run/`, `/a2a/`) pencere Langflow API'sini kullanır ve anahtar zorunludur. Langflow tek metin aldığı için kullanıcı ve sayfa bilgisi mesajın sonuna `[Site bilgisi: ...]` olarak eklenir.

## Kendi arayüzünüz

`site/src/main.js` içindeki `startChat(products)` satırını kaldırıp kendi kodunuzu başlatın. Sayfa bilgisine tarayıcıdan ulaşabilirsiniz:

    Insider.systemRules.call("getCurrentProduct")
    Insider.insiderObject.user.uuid
    Insider.insiderObject.basket

Hazır pencerenin kodu `site/src/chat.js`, `asistan.js`, `baglanti.js` ve `config.js` dosyalarındadır.
