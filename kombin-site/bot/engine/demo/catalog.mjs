import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createApi } from '../../../../kombin-api/src/api.mjs';
import { createDataClient } from '../../data/client.mjs';

// Run the repository's HTTP catalog implementation with the shipped catalog only.
// This local demo never loads users, history, credentials or external endpoints.
export async function localCatalog() {
  const products = JSON.parse(readFileSync(new URL('../../../../data/catalog/catalog.json', import.meta.url), 'utf8'));
  const store = JSON.parse(readFileSync(new URL('../../../site/public/products.json', import.meta.url), 'utf8'));
  const byCode = new Map(store.map(p => [p.code, p]));
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE events(event_name TEXT)');
  const api = createApi({ products, users: [], db });
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url.startsWith('/api/v1/catalog/products?')) return api(req, res);
    res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const data = createDataClient({ baseUrl: `http://127.0.0.1:${server.address().port}/api/v1`, apiKey: '' });
  return {
    data, count: products.length,
    dresses: store.filter(p => p.type === 'Elbise' && p.gender === 'kadin').map(p => ({
      code: p.code, name: p.name, sizes: p.sizes.filter(s => !p.soldOut.includes(s)),
    })).filter(p => p.sizes.length),
    matches(item) {
      const p = byCode.get(item.code);
      return p && p.image === item.image && p.color === item.color && Math.round(p.price * 100) === item.priceK &&
        p.sizes.includes(item.size) && !p.soldOut.includes(item.size);
    },
    async close() { await new Promise(resolve => server.close(resolve)); db.close(); },
  };
}
