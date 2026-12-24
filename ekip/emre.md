# Emre

- 15.57: 3B maskot Kıvrım `feat/maskot` dalında (`site/src/maskot.js`, önizleme `/maskot.html`); `three` paketi eklendi, `npm install` gerekir. Sohbete henüz bağlı değil: görev `kombin-site/maskot/BAGLAMA_PROMPTU.md`, `chat.js`, `asistan.js` ve CSS değişecek. Telefonda denenmedi.

- 16.02: Yerel feat/maskot kontrolü: katalog 200 (20.181 ürün), /chat OPTIONS 204. Git ve npm 403; Vite bu Linux ortamında doğrulanamadı.
- 16.16: Kıvrım sohbete bağlandı: sağ altta balonlu maskot, tıklayınca askılıklı stil sayfası (`kivrim.js`, `aski.js`, `kivrim.css`; `chat.js`, `asistan.js`, `index.html` değişti). Öneri motoru gelene kadar `node maskot/sahte-bot.mjs` (3001) ile denenir. Gerçek telefonda denenmedi.
- 16.22: `bot/stilist/` eklendi (`bot/engine/index.mjs` onu bağlar; balabanom'un motoru gelince bu satırda seçilir): LLM gerçek katalogdan seçiyor, hata verirse kural seçiyor; stok ve bütçe canlı doğrulanıyor. `bot/data` `feat/data` dalından alındı. Botun `.env` dosyasında `LLM_TIMEOUT_MS=5000` olmalı. Eksik: önerinin nedeni cevaba yazılmıyor (`reply.mjs`, Can).
