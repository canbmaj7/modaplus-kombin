import { createServer } from 'node:http';
import { niyetCoz, norm } from './intent.mjs';
import { gecerliBeden, gecerliKod, kurus, stokluBedenler, sunucuAyarlari, urunKodu } from './llm.mjs';
import { kombinYaniti, netlestir, yanit } from './reply.mjs';
import { shoppingTurn } from './shopping.mjs';
export { istegiAyir } from './intent.mjs';

const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const kimlik = s => typeof s === 'string' && /^[\w-]{1,128}$/.test(s);
const ttl = 20 * 60 * 1000;

function gecerli({ message, session_id, user_id, context } = {}) {
  return typeof message === 'string' && message.trim() && message.length <= 2000 &&
    kimlik(session_id) && (user_id == null || (typeof user_id === 'string' && /^u_\d{1,16}$/.test(user_id))) &&
    (context === undefined || (context && typeof context === 'object' && !Array.isArray(context) &&
      (context.product == null || (typeof context.product === 'string' && /^MP\d{1,15}$/.test(context.product))) &&
      (context.selected_code == null || gecerliKod(context.selected_code)) &&
      (context.product_size == null || gecerliBeden(context.product_size)) &&
      (context.cart === undefined || Array.isArray(context.cart))));
}

function birlestir(intent, context, last) {
  const code = intent.code ?? context.product ?? last?.code ?? null;
  if (last?.code && code !== last.code) last = null;
  const istek = { ...intent.istek };
  for (const key of Object.keys(istek)) {
    // A previous target or its color is not a request about the next item.
    if (key !== 'parca' && key !== 'renk') istek[key] ??= last?.istek[key] ?? null;
  }
  return {
    ...intent, code, istek, previous: last?.result ?? null,
    budgetK: intent.budgetK ?? last?.budgetK ?? null,
    scope: intent.scope ?? last?.scope ?? 'extra',
    beden: intent.beden ?? last?.beden ?? null,
    exclude: [...new Set([...(last?.exclude ?? []), ...intent.exclude])],
  };
}

// Eski adaylar/kontrolEt sözleşmesi yalnızca ek parçaların fiyatını doğrular.
async function eskiMotor(input, profile, kombin, sec) {
  const istek = { ...input.istek, parca: input.code };
  const products = await kombin.adaylar(istek, profile);
  const byCode = new Map();
  const avoid = new Set(input.exclude.map(norm));
  for (const p of products) {
    const code = urunKodu(p);
    if (!gecerliKod(code) || code === input.code || avoid.has(norm(p.color)) || kurus(p.price) === null) continue;
    const sizes = stokluBedenler(p).filter(s => !input.beden || s === input.beden || s === 'Standart');
    if (!sizes.length) continue;
    byCode.set(code, { ...p, sizes: p.sizes.filter(s => sizes.includes(s.size) && s.in_stock === true) });
  }
  if (!byCode.size) return null;

  async function check(choice) {
    const parts = choice?.parcalar;
    if (!Array.isArray(parts) || parts.length < 1 || parts.length > 3) return null;
    const used = new Set(), items = [];
    let extraK = 0;
    for (const part of parts) {
      const p = byCode.get(part?.kod);
      if (!p || used.has(part.kod) || !stokluBedenler(p).includes(part.beden)) return null;
      used.add(part.kod);
      extraK += kurus(p.price);
      items.push({ code: part.kod, size: part.beden, in_stock: true });
    }
    if (!Number.isSafeInteger(extraK) || (input.budgetK !== null && extraK > input.budgetK)) return null;
    const parcalar = items.map(({ code, size }) => ({ kod: code, beden: size }));
    const verification = await kombin.kontrolEt({ parcalar });
    return verification?.gecerli === true ? { status: 'ok', anchor: input.code, items, extraK } : null;
  }

  // Eski seçici isteğe bağlıdır. Varsayılan GPT çağrısı yalnızca niyet çıkarır.
  if (sec) {
    let choice;
    try { choice = await sec(istek, [...byCode.values()]); } catch { /* Yedek de aynı kontrollerden geçer. */ }
    const valid = await check(choice);
    if (valid) return valid;
  }
  return check(await kombin.yedekKombin(istek, profile));
}

// Veri ve motor paketleri sunucuya ayrı enjekte edilir; test ürünü canlı yanıta girmez.
export function createChatServer({ resolve, recommend, shoppingRecommend = recommend, findProducts, visualSearch,
  data = {}, kombin = {}, musteri = {}, llm, stil, now = Date.now } = {}) {
  const sessions = new Map(), pending = new Set();
  let readingImage = false;

  // Image bytes stay out of chat sessions, model prompts and third-party adapters.
  async function photo(req, send) {
    if (!/^image\/(?:webp|jpeg|png)$/i.test(req.headers['content-type'] ?? '')) return send(415, { error: 'JPG, PNG veya WebP gerekli.' });
    if (readingImage) return send(429, { error: 'Bir fotoğraf işleniyor. Biraz sonra tekrar dene.' });
    const limit = 6 * 1024 * 1024;
    if (Number(req.headers['content-length']) > limit) return send(413, { error: 'Fotoğraf en fazla 6 MB olabilir.' });
    readingImage = true;
    const timer = setTimeout(() => req.destroy(), 15000);
    try {
      let message;
      try { message = decodeURIComponent(req.headers['x-kivrim-query'] ?? '').trim() || 'benzerini bul'; }
      catch { return send(400, { error: 'Geçersiz arama.' }); }
      if (message.length > 200) return send(400, { error: 'Arama çok uzun.' });
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > limit) { req.resume(); return send(413, { error: 'Fotoğraf en fazla 6 MB olabilir.' }); }
        chunks.push(chunk);
      }
      clearTimeout(timer);
      if (!bytes) return send(400, { error: 'Fotoğraf boş.' });
      if (req.headers['x-kivrim-shopping'] === '1') {
        const body = { message, session_id: req.headers['x-kivrim-session'], user_id: req.headers['x-kivrim-user'],
          context: { shopping_v: 1 } };
        if (!gecerli(body)) return send(400, { error: 'Geçersiz sohbet isteği.' });
        return await dispatch(body, send, Buffer.concat(chunks));
      }
      const intent = await niyetCoz(message, async () => ({}));
      if (!intent.istek) return send(200, { reply: intent.question ?? 'Fotoğraf için bir ürün türü yazabilir misin?' });
      const result = await findProducts({ message, intent, image: Buffer.concat(chunks), context: {} }, data);
      return send(200, { reply: result.text });
    } catch { return send(200, { reply: 'Görsel arama sonucu doğrulanamadı. Tekrar deneyebilir misin?' }); }
    finally { clearTimeout(timer); readingImage = false; }
  }
  const legacy = !recommend && ['adaylar', 'kontrolEt', 'yedekKombin'].every(k => typeof kombin[k] === 'function');
  async function chat({ message, session_id, user_id, context = {} }, image) {
    const v2 = context.stylist_v === 2;
    const shopping = context.shopping_v === 1;
    const izin = v2 && context.personalize === true && !!user_id;
    const key = JSON.stringify([session_id, user_id ?? null, izin, shopping]);
    const time = now();
    for (const [id, state] of sessions) {
      if (state.expires <= time || (state.session === session_id && id !== key)) sessions.delete(id);
    }
    const last = sessions.get(key);
    function save(fields) {
      if (sessions.get(key) !== last) return;
      sessions.delete(key);
      if (sessions.size >= 100) sessions.delete(sessions.keys().next().value);
      sessions.set(key, { session: session_id, ...fields, expires: now() + ttl });
    }
    if (shopping) {
      const { state, response } = await shoppingTurn(last?.shopping, { message, context, image },
        { data, resolve, recommend: shoppingRecommend, findProducts, visualSearch });
      if (response.status !== 'error') save({ shopping: state });
      return response;
    }
    // Dolap ve stil adımları yalnızca v2 oturumunda tutulur.
    const ek = stil && v2 ? last?.ek ?? stil.yeni() : null;
    function kaydet({ code, istek, beden, budgetK, scope, exclude }, result) {
      save({ code, istek, beden, budgetK, scope, exclude, result, ek });
    }

    const tur = ek && await stil.once({ message, context, last, ek }, data);
    if (tur?.cevap) { kaydet(tur.input, tur.result); return tur.cevap; }
    const awaitingShoe = last?.code && !last.result && !last.beden && (!context.product || context.product === last.code);
    if (awaitingShoe && /^\d{2}$/.test(message.trim())) message = `ayakkabı ${message.trim()}`;
    const intent = tur?.input ? { action: 'build' } : await niyetCoz(message, tur?.mod ? async () => ({}) : resolve, context);
    if (intent.action === 'hello') return yanit(v2, 'hello', 'Merhaba, ben Modi. Bir parçayla başlayalım mı?');
    if (intent.action === 'clarify') return yanit(v2, 'clarify', intent.question);
    const shoeAnswer = awaitingShoe && /^(?:ayakkabi\s*)?\d{2}(?:\s*numara)?[.!]?$/u.test(norm(message.trim()));
    if (findProducts && !tur && !shoeAnswer) {
      try {
        const found = await findProducts({ message, intent, context }, data);
        if (found) return yanit(v2, found.status, found.text);
      } catch { return yanit(v2, 'error', 'Ürünlerin fiyatını ve stoğunu doğrulayamadım. Tekrar deneyebilir misin?'); }
    }
    const input = tur?.input ?? birlestir(intent, context, last);
    if (['cheaper', 'swap'].includes(input.action) && !input.previous) {
      return yanit(v2, 'clarify', 'Önce bir kombin oluşturalım. Hangi parçayı sabit tutalım?');
    }
    if (!recommend && (!legacy || !input.code)) {
      if (!last?.result) kaydet(input, null);
      return netlestir(v2, input);
    }
    if (legacy && input.scope === 'all') return yanit(v2, 'clarify', 'Şu an sadece ek tutarı doğrulayabiliyorum. Ek parçalar için bütçen nedir?');
    if (legacy && input.action !== 'build') return yanit(v2, 'clarify', 'Tek parça değişimini doğrulayamıyorum. Yeni bir kombin ister misin?');

    let profile = legacy ? { cinsiyet: null, yas: null, bedenler: {}, dolap: [], sonBakilanlar: [] }
      : { colors: [], support: {}, source: 'context' };
    if (izin && input.istek.kime !== 'hediye') {
      try {
        const p = legacy ? await musteri.musteriGetir?.(user_id) : await data.getProfile?.(user_id);
        if (p && typeof p === 'object' && !Array.isArray(p)) profile = p;
      } catch { /* Geçmiş olmadan devam et. */ }
    }
    const result = legacy ? await eskiMotor(input, profile, kombin, llm) ?? { status: 'no_match' }
      : ek ? await stil.oner({ ...input, profile, cart: context.cart ?? [] }, data, { ek, tur, izin, recommend })
      : await recommend({ ...input, profile, cart: context.cart ?? [] }, data);
    if (result?.cevap) { kaydet(input, last?.code === input.code ? last.result : null); return result.cevap; }
    if (result?.status === 'clarify') {
      if (!last?.result) kaydet(input, null);
      return yanit(v2, 'clarify', result.question ?? 'Hangi parçayı hangi bedenle kombinleyelim?');
    }
    if (result?.status === 'no_match') return yanit(v2, 'no_match', 'Bu koşullarda uygun bir kombin bulamadım. Bir koşulu değiştirmek ister misin?');
    if (result?.status !== 'ok') throw new Error('Motor yanıtı alınamadı');
    const son = result.input ?? input;
    const response = kombinYaniti(v2, son, result, legacy);
    kaydet({ ...son, code: typeof result.anchor === 'string' ? result.anchor : result.anchor.code }, result);
    return ek ? stil.bitir(response, result, son, ek) : response;
  }

  return createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const origin = req.headers.origin;
    if (origin && !origins.has(origin)) return send(403, { error: 'İzin verilmeyen kaynak.' });
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    const path = req.url.split('?')[0];
    if (path === '/chat/capabilities' && req.method === 'GET' && findProducts && recommend) {
      return send(200, { service: 'kivrim', shopping_v: 1 });
    }
    const isPhoto = findProducts && path === '/chat/image';
    if (!isPhoto && !['/chat', '/'].includes(path)) return send(404, { error: 'Adres bulunamadı.' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Kivrim-Query, X-Kivrim-Shopping, X-Kivrim-Session, X-Kivrim-User' });
      return res.end();
    }
    if (req.method !== 'POST') return send(405, { error: 'POST gerekli.' });
    if (isPhoto) return photo(req, send);
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return send(415, { error: 'JSON gerekli.' });
    let body;
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > 16384) { req.resume(); return send(413, { error: 'İstek çok büyük.' }); }
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!body || !gecerli(body)) return send(400, { error: 'Geçersiz sohbet isteği.' });
    } catch { return send(400, { error: 'Geçersiz JSON.' }); }
    return dispatch(body, send);
  });

  async function dispatch(body, send, image) {
    const error = reply => body.context?.shopping_v === 1 ? { reply, cards: [], status: 'error' }
      : yanit(body.context?.stylist_v === 2, 'error', reply);
    if (pending.size >= 24 || pending.has(body.session_id)) {
      return send(200, error('Bir istek işleniyor. Biraz sonra tekrar dene.'));
    }
    pending.add(body.session_id);
    try { send(200, await chat(body, image)); }
    catch { send(200, error('Şu an kombini doğrulayamıyorum. Tekrar deneyebilir misin?')); }
    finally { pending.delete(body.session_id); }
  }
}

async function optional(name) {
  const url = new URL(name, import.meta.url);
  try { return await import(url); }
  catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && error.url === url.href) return {};
    throw error;
  }
}

if (import.meta.main) {
  const local = process.argv.includes('--local');
  const port = local ? Number(process.argv.find(arg => arg.startsWith('--port='))?.slice(7) ?? 3000)
    : Number(sunucuAyarlari().BOT_PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('BOT_PORT 1–65535 olmalı.');
  const [engine, data, kombin, musteri] = await Promise.all([
    optional('./engine/index.mjs'), optional('./data/index.mjs'), optional('./kombin.mjs'), optional('./musteri.mjs'),
  ]);
  const { findProducts } = await optional('./engine/search.mjs');
  // --local never loads .env, profile data or an external intent provider.
  const recommend = engine.createStoreRecommender?.({ local }) ?? engine.recommend;
  const options = { recommend, shoppingRecommend: engine.recommend, stil: engine.stil, findProducts, data, kombin, musteri };
  if (local) {
    const { createDataClient } = await import('./data/client.mjs');
    const { search, byCodes } = createDataClient({ baseUrl: 'http://127.0.0.1:8080/api/v1', apiKey: '' });
    options.data = { search, byCodes };
    options.resolve = async () => ({});
  }
  const server = createChatServer(options);
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? 'Bot portu kullanımda. BOT_PORT ile değiştir.' : 'Bot başlatılamadı.');
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => console.log(`Modi: http://localhost:${port}/chat`));
}
