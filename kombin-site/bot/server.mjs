import { createServer } from 'node:http';
import { niyetCoz } from './intent.mjs';
import { kombinYaniti, netlestir, yanit } from './reply.mjs';

const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const kimlik = s => typeof s === 'string' && /^[\w-]{1,128}$/.test(s);
const ttl = 20 * 60 * 1000;

function gecerli({ message, session_id, user_id, context } = {}) {
  return typeof message === 'string' && message.trim() && message.length <= 2000 &&
    (session_id === undefined || kimlik(session_id)) && (user_id == null || kimlik(user_id)) &&
    (context === undefined || (context && typeof context === 'object' && !Array.isArray(context) &&
      (context.product == null || (typeof context.product === 'string' && /^MP\d{1,15}$/.test(context.product))) &&
      (context.cart === undefined || Array.isArray(context.cart))));
}

function birlestir(intent, context, last) {
  const code = intent.code ?? context.product ?? last?.code ?? null;
  if (last?.code && code !== last.code) last = null;
  const istek = { ...intent.istek };
  for (const key of Object.keys(istek)) istek[key] ??= last?.istek[key] ?? null;
  return {
    ...intent, code, istek, previous: last?.result ?? null,
    budgetK: intent.budgetK ?? last?.budgetK ?? null,
    scope: intent.scope ?? last?.scope ?? 'extra',
    beden: intent.beden ?? last?.beden ?? null,
    exclude: [...new Set([...(last?.exclude ?? []), ...intent.exclude])],
  };
}

// Veri ve motor paketleri sunucuya ayrı enjekte edilir; test ürünü canlı yanıta girmez.
export function createChatServer({ resolve, recommend, data = {}, now = Date.now } = {}) {
  const sessions = new Map();
  async function chat({ message, session_id, user_id, context = {} }) {
    const v2 = context.stylist_v === 2;
    const izin = v2 && context.personalize === true && !!user_id;
    const key = session_id && JSON.stringify([session_id, user_id ?? null, izin]);
    const time = now();
    for (const [id, state] of sessions) if (state.expires <= time) sessions.delete(id);
    const last = sessions.get(key);
    function kaydet(input, result) {
      if (!key || sessions.get(key) !== last) return;
      sessions.delete(key);
      if (sessions.size >= 100) sessions.delete(sessions.keys().next().value);
      const { code, istek, beden, budgetK, scope, exclude } = input;
      sessions.set(key, { code, istek, beden, budgetK, scope, exclude, result, expires: now() + ttl });
    }

    const intent = await niyetCoz(message, resolve);
    if (intent.action === 'hello') return yanit(v2, 'hello', 'Merhaba, ben Kıvrım. Bir parçayla başlayalım mı?');
    if (intent.action === 'clarify') return yanit(v2, 'clarify', 'Yalnızca istediğin parçayı ve varsa bütçeni yazabilir misin?');
    const input = birlestir(intent, context, last);
    if (['cheaper', 'swap'].includes(input.action) && !input.previous) {
      return yanit(v2, 'clarify', 'Önce bir kombin oluşturalım. Hangi parçayı sabit tutalım?');
    }
    if (!recommend) {
      if (!last?.result) kaydet(input, null);
      return netlestir(v2, input);
    }

    let profile = { colors: [], support: {}, source: 'context' };
    if (izin && data.getProfile) {
      try { profile = await data.getProfile(user_id) ?? profile; } catch { /* Geçmiş olmadan devam et. */ }
    }
    const result = await recommend({ ...input, profile, cart: context.cart ?? [] }, data);
    if (result?.status === 'clarify') {
      if (!last?.result) kaydet(input, null);
      return yanit(v2, 'clarify', 'Hangi parçayı hangi bedenle kombinleyelim?');
    }
    if (result?.status === 'no_match') return yanit(v2, 'no_match', 'Bu koşullarda uygun bir kombin bulamadım. Bir koşulu değiştirmek ister misin?');
    if (result?.status !== 'ok') throw new Error('Motor yanıtı alınamadı');
    const response = kombinYaniti(v2, input, result);
    kaydet({ ...input, code: typeof result.anchor === 'string' ? result.anchor : result.anchor.code }, result);
    return response;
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
    if (!['/chat', '/'].includes(req.url)) return send(404, { error: 'Adres bulunamadı.' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' });
      return res.end();
    }
    if (req.method !== 'POST') return send(405, { error: 'POST gerekli.' });
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return send(415, { error: 'JSON gerekli.' });
    let body;
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 32768) return send(413, { error: 'İstek çok büyük.' });
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!body || !gecerli(body)) return send(400, { error: 'Geçersiz sohbet isteği.' });
    } catch { return send(400, { error: 'Geçersiz JSON.' }); }
    try { send(200, await chat(body)); }
    catch { send(200, yanit(body.context?.stylist_v === 2, 'error', 'Şu an kombini doğrulayamıyorum. Tekrar deneyebilir misin?')); }
  });
}

if (import.meta.main) {
  createChatServer().listen(3000, '127.0.0.1', () => console.log('Kıvrım: http://localhost:3000/chat'));
}
