import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { sec, urunKodu, stokluBedenler, gecerliKod, gecerliBeden, kurus } from './llm.mjs';

const EMPTY = Object.freeze({ cinsiyet: null, yas: null, bedenler: Object.freeze({}), dolap: Object.freeze([]), sonBakilanlar: Object.freeze([]) });
const ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const CORS = { 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', Vary: 'Origin' };
const TTL = 20 * 60_000;
const norm = (s) => String(s ?? '').toLocaleLowerCase('tr-TR').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '');
const object = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const safeText = (s) => typeof s === 'string' ? s.replace(/\[\[|\]\]/g, '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200) : '';
const COLORS = ['Siyah', 'Beyaz', 'Lacivert', 'Bej', 'Gri', 'Kırmızı', 'Mavi', 'Kahverengi', 'Yeşil', 'Pembe', 'Mor', 'Turuncu', 'Sarı'];
const MONEY = /(?<![\w.,])((?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?)\s*(tl\b|₺|lira\b)/;
const FORMAT = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
const tl = (k) => `${FORMAT.format(k / 100)} TL`;

export function istegiAyir(message, context, previous = null) {
  const text = norm(message);
  const code = message.match(/\bMP\d{1,12}\b/i)?.[0].toUpperCase();
  const newAnchor = code || (gecerliKod(context.product) ? context.product : null);
  const fromCart = /\bsepet[\w]*\b/.test(text);
  const cartCodes = [...new Set((Array.isArray(context.cart) ? context.cart : []).map((p) => p?.code).filter(gecerliKod))];
  if (!code && fromCart && cartCodes.length !== 1) return { soru: 'Sepetindeki hangi parçayı baz alayım? Ürün kodunu yazabilir misin?' };
  const parca = code || (fromCart ? cartCodes[0] : newAnchor || previous?.istek.parca || null);
  const prior = previous?.istek.parca === parca ? previous : null;
  const foundMoney = text.match(MONEY);
  if ((foundMoney && /[-−]\s*$/.test(text.slice(0, foundMoney.index))) || (foundMoney && MONEY.test(text.slice(foundMoney.index + foundMoney[0].length)))) return { soru: 'Tek bir negatif olmayan TL bütçesi yazabilir misin?' };
  if ((!foundMoney && /\b\d[\d.,]*\s*(?:bin|tl\b|₺|lira\b)/.test(text)) || (foundMoney && /\b\d+\s+bin\b/.test(text))) return { soru: 'Bütçeyi rakamla yazar mısın? Örneğin 2.000 TL.' };
  const value = foundMoney ? Number(foundMoney[1].replaceAll('.', '').replace(',', '.')) : prior?.istek.butce ?? null;
  if (value !== null && kurus(value) === null) return { soru: 'Bütçe için geçerli bir TL tutarı yazabilir misin?' };
  if (/hepsi dahil|toplam butce|tum kombin dahil/.test(text)) return { soru: 'Bu sürüm sadece ek parçaların bütçesini hesaplıyor. Yeni parçalar için ayırdığın tutar nedir?' };
  const excluded = COLORS.filter((c) => new RegExp(`\\b${norm(c)}\\s+(?:istemiyorum|olmasin|haric|disinda|olmasın)\\b`).test(text));
  const renk = COLORS.find((c) => !excluded.includes(c) && new RegExp(`\\b${norm(c)}\\b`).test(text)) ?? prior?.istek.renk ?? null;
  const avoid = excluded.length ? [...new Set([...(prior?.avoid ?? []), ...excluded].map(norm))] : prior?.avoid ?? [];
  const ortam = /ofis|toplanti|is gorusmesi/.test(text) ? 'ofis' : /dugun|davet|nisan|aksam/.test(text) ? 'davet' : /gunluk|rahat/.test(text) ? 'günlük' : prior?.istek.ortam ?? null;
  const kime = /hediye/.test(text) ? 'hediye' : /kendime|kendim icin/.test(text) ? null : prior?.istek.kime ?? null;
  const beden = text.match(/\b(\d{2})\s*numara\b|\b(xxs|xs|s|m|l|xl|xxl|\d{2})\s*beden\b|\b(?:bedenim|numaram)\s+(xxs|xs|s|m|l|xl|xxl|\d{2})\b/i)?.slice(1).find(Boolean)?.toUpperCase() ?? prior?.beden ?? null;
  if (/\bdegistir|\bdaha ucuz|\bdaha ekonomik/.test(text)) return { soru: 'Tek parça değiştirme henüz hazır değil. İstersen yeni bir kombin için ek bütçe belirleyelim.' };
  if (/^[\d\s.,]+$/.test(text) && !foundMoney) return { soru: 'Bu sayı beden mi, bütçe mi? Örneğin “38 numara” veya “2.000 TL” yaz.' };
  if (!parca && !ortam && !renk && value === null && !kime) return { soru: 'Hangi parçayı kombinleyelim? Bir ürün sayfasından sorabilir veya ürün kodunu yazabilirsin.' };
  return { istek: { ortam, butce: value, renk, kime, parca }, avoid, beden };
}

async function optional(name) {
  const url = new URL(name, import.meta.url);
  try { return await import(url); }
  catch (err) {
    if (err?.code === 'ERR_MODULE_NOT_FOUND' && err?.url === url.href) return {};
    throw err;
  }
}

function validateCandidate(result, byCode, turn) {
  const parts = result?.parcalar;
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > 3) return null;
  let total = 0;
  const used = new Set();
  for (const p of parts) {
    if (!gecerliKod(p?.kod) || !gecerliBeden(p?.beden) || used.has(p.kod)) return null;
    const product = byCode.get(p.kod), price = kurus(product?.price);
    if (!product || !stokluBedenler(product).includes(p.beden) || price === null) return null;
    used.add(p.kod);
    total += price;
  }
  if (!Number.isSafeInteger(total) || (turn.istek.butce !== null && total > kurus(turn.istek.butce))) return null;
  return { parcalar: parts.map(({ kod, beden }) => ({ kod, beden })), total };
}

function format(result, context, status, budget = null) {
  let reply = result?.reply;
  if (status === 'ok') {
    const { parcalar, total } = result;
    reply = `Önerdiğim parçalar: ${parcalar.map((p) => `${p.kod} (${p.beden})`).join(', ')}. Ek tutar ${tl(total)}.\n[[kombin:${parcalar.map((p) => `${p.kod}:${p.beden}`).join(',')}]]`;
    // Eski mağaza kombin işaretini tanımasa da ayrı sepet eylemlerini tanır.
    reply += `\n${parcalar.map((p) => `[[sepet:${p.kod}:${p.beden}]]`).join(' ')}`;
  }
  if (context.stylist_v === 2) {
    const remainingK = status === 'ok' && budget !== null ? kurus(budget) - result.total : null;
    const anchor = status === 'ok' && gecerliKod(result.anchor) ? result.anchor : null;
    // İşaret pazarlığı: yalnız doğrulanmış, cevabın içinde görünen bir sabit kodla ok meta döner.
    if (status === 'ok' && anchor) reply = `Sabit parça: ${anchor}. ${reply}`;
    if (status !== 'ok' || anchor) reply += `\n[[stil:v2:${JSON.stringify({ status, anchor, changed: null, deltaK: null, remainingK, scope: remainingK === null ? null : 'extra' })}]]`;
  }
  return { reply };
}

async function readJson(req) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > 16384) { req.resume(); return null; }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

export function createChatServer({ kombin = {}, musteri = {}, llm = sec, now = Date.now } = {}) {
  const sessions = new Map(), pending = new Set();
  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    const send = (status, body) => res.writeHead(status, { ...CORS, ...(ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}), 'Content-Type': 'application/json; charset=utf-8' }).end(body === undefined ? undefined : JSON.stringify(body));
    const path = req.url?.split('?')[0];
    if (!['/', '/chat'].includes(path)) return send(404, { error: 'Uç bulunamadı.' });
    if (origin && !ORIGINS.has(origin)) return send(403, { error: 'Bu kaynaktan erişim kapalı.' });
    if (req.method === 'OPTIONS') return send(204);
    if (req.method !== 'POST') return send(405, { error: 'POST bekleniyor.' });
    let body;
    try { body = await readJson(req); } catch { return send(400, { error: 'İstek okunamadı.' }); }
    if (!object(body) || typeof body.message !== 'string' || !body.message.trim() || body.message.length > 2000 || typeof body.session_id !== 'string' || !/^[\w-]{1,128}$/.test(body.session_id) || (body.user_id != null && (typeof body.user_id !== 'string' || !/^u_\d{1,16}$/.test(body.user_id))) || (body.context !== undefined && !object(body.context))) return send(400, { error: 'Geçersiz sohbet isteği.' });
    const { message, session_id, user_id = null, context = {} } = body;
    const answer = (status, reply) => send(200, format({ reply }, context, status));
    if (/^(merhaba|selam|hello|hi)[!.\s]*$/.test(norm(message.trim()))) return answer('hello', 'Merhaba, ben Kıvrım. Hangi parçayı kombinleyelim?');
    if (pending.size >= 24 || pending.has(session_id)) return answer('error', 'Bir istek işleniyor. Biraz sonra tekrar dene.');
    const key = JSON.stringify([session_id, user_id, context.personalize === true]);
    for (const [k, item] of sessions) if (now() - item.at >= TTL || (item.session === session_id && k !== key)) sessions.delete(k);
    pending.add(session_id);
    try {
      const turn = istegiAyir(message, context, sessions.get(key)?.turn);
      if (turn.soru) return answer('clarify', turn.soru);
      if (typeof kombin.adaylar !== 'function' || typeof kombin.kontrolEt !== 'function' || typeof kombin.yedekKombin !== 'function') return answer('error', 'Kombin servisi henüz bağlı değil. Biraz sonra tekrar dene.');
      let profile = EMPTY;
      if (user_id && context.personalize === true && turn.istek.kime !== 'hediye' && typeof musteri.musteriGetir === 'function') {
        try { const p = await musteri.musteriGetir(user_id); if (object(p)) profile = p; } catch { /* bağlamsal devam */ }
      }
      const products = await kombin.adaylar(turn.istek, profile);
      const byCode = new Map();
      for (const p of Array.isArray(products) ? products : []) {
        const code = urunKodu(p), sizes = stokluBedenler(p);
        if (!gecerliKod(code) || code === turn.istek.parca || turn.avoid.includes(norm(p.color)) || !sizes.length || kurus(p.price) === null) continue;
        if (turn.beden && !sizes.includes(turn.beden) && !sizes.includes('Standart')) continue;
        const item = turn.beden ? { ...p, sizes: p.sizes.filter((s) => s.size === turn.beden || s.size === 'Standart') } : p;
        byCode.set(code, item);
      }
      if (!byCode.size) return answer('no_match', 'Taranan seçeneklerde bu koşullara uyan parça bulamadım. Hangi koşulu değiştirebiliriz?');
      const check = async (choice) => {
        const validated = validateCandidate(choice, byCode, turn);
        if (!validated) return null;
        const verification = await kombin.kontrolEt({ parcalar: validated.parcalar });
        return verification?.gecerli === true ? validated : null;
      };
      let choice;
      try { choice = await llm(turn.istek, [...byCode.values()]); } catch { choice = null; }
      let valid = await check(choice);
      if (!valid) valid = await check(await kombin.yedekKombin(turn.istek, profile));
      if (!valid) return answer('no_match', 'Stok, beden ve bütçe kontrollerini geçen bir kombin bulamadım. Tekrar deneyelim mi?');
      sessions.delete(key);
      sessions.set(key, { session: session_id, at: now(), turn });
      if (sessions.size > 100) sessions.delete(sessions.keys().next().value);
      return send(200, format({ ...valid }, context, 'ok', turn.istek.butce));
    } catch { return answer('error', safeText('Kataloğu şu an doğrulayamıyorum. Biraz sonra tekrar dene.')); }
    finally { pending.delete(session_id); }
  });
}

// Takım modülleri yokken selam ve hata yolu yine çalışır; gerçek öneri uydurulmaz.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [kombin, musteri] = await Promise.all([optional('./kombin.mjs'), optional('./musteri.mjs')]);
  const port = Number(process.env.BOT_PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('BOT_PORT 1–65535 olmalı.');
  const server = createChatServer({ kombin, musteri });
  server.on('error', (err) => { console.error(err.code === 'EADDRINUSE' ? 'Bot portu kullanımda. BOT_PORT ile değiştir.' : 'Bot başlatılamadı.'); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`Kıvrım: http://localhost:${port}/chat`));
}
