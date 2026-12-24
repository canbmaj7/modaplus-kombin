import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { localCatalog } from './catalog.mjs';
import { openKnowledge, openVision } from '../knowledge.mjs';
import { createRecommender } from '../index.mjs';

const port = 4178;
const catalog = await localCatalog();
const knowledge = openKnowledge();
const vision = openVision();
const recommend = createRecommender({ knowledge, vision });
const offers = new Map();
const assets = new Map([['/', ['index.html', 'text/html']], ['/style.css', ['style.css', 'text/css']], ['/app.js', ['app.js', 'text/javascript']]]);
const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);

function build({ code, size, shoe, amount, scope, exclude, occasion }) {
  if (!catalog.dresses.some(d => d.code === code) || !/^(XS|S|M|L|XL)$/.test(size) ||
      !/^(3[6-9]|4[01])$/.test(shoe) || !['extra', 'all'].includes(scope) ||
      typeof amount !== 'string' || !/^\d{1,7}([.,]\d{1,2})?$/.test(amount) ||
      typeof exclude !== 'string' || exclude.length > 32 || !['ofis', 'davet', 'günlük', 'spor'].includes(occasion)) return null;
  const [whole, fraction = ''] = amount.split(/[.,]/);
  return { intent: 'build', anchor: { code, size }, constraints: {
    sizeBySlot: { footwear: shoe }, excludedColors: exclude ? [exclude] : [], occasion,
    budget: { scope, limitK: Number(whole) * 100 + Number(fraction.padEnd(2, '0')) },
  } };
}

const server = createServer(async (req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const send = (body, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (!hosts.has(req.headers.host) || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) return send({}, 403);
  try {
    if (req.method === 'GET') {
      if (req.url === '/catalog') return send({ dresses: catalog.dresses, count: catalog.count, vectors: vision?.size ?? 0 });
      const image = /^\/urunler\/\d+\.webp$/.test(req.url);
      const asset = image ? ['../../../site/public' + req.url, 'image/webp'] : assets.get(req.url);
      if (!asset) return send({}, 404);
      const bytes = await readFile(new URL(asset[0], import.meta.url));
      return res.writeHead(200, { 'Content-Type': asset[1] + (image ? '' : '; charset=utf-8') }).end(bytes);
    }
    if (req.method !== 'POST' || req.url !== '/recommend') return send({}, 404);
    if (req.headers['content-type'] !== 'application/json') return send({}, 415);
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > 2048) { req.resume(); return send({}, 413); }
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const now = Date.now();
    for (const [id, entry] of offers) if (entry.expires <= now) offers.delete(id);
    let input;
    if (body?.intent === 'build') input = build(body);
    else if (['swap', 'cheaper'].includes(body?.intent) && ['footwear', 'jewelry'].includes(body.slot)) {
      const previous = offers.get(body.id)?.result;
      if (!previous) return send({ status: 'expired' }, 409);
      input = { intent: body.intent, previous, swapSlot: body.slot };
    }
    if (!input) return send({ status: 'invalid' }, 400);
    const start = performance.now();
    const result = await recommend(input, catalog.data);
    if (result.status !== 'ok') return send(result);
    if (![result.anchor, ...result.items].every(catalog.matches)) return send({ status: 'mismatch' }, 409);
    const id = randomUUID();
    if (offers.size >= 100) offers.delete(offers.keys().next().value);
    offers.set(id, { expires: now + 1200000, result });
    return send({ ...result, id, elapsed: Math.round(performance.now() - start) });
  } catch (error) {
    return send({ status: 'error' }, error instanceof SyntaxError ? 400 : 500);
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Kıvrım http://localhost:${port} · ${catalog.count} ürün · ${vision?.size ?? 0} vektör`));
