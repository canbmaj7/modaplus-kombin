import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsPhoto, storeBot } from '../src/kivrim.js';

const origin = 'http://localhost:5173';

test('only an unconfigured local store defaults to the local bot without credentials', () => {
  const config = { url: '', apiKey: 'unused' };
  assert.deepEqual(storeBot(config, origin), { url: 'http://127.0.0.1:3000/chat', apiKey: '' });
  assert.equal(storeBot(config, 'https://shop.invalid'), config);
  const custom = { url: 'https://other.invalid/chat' };
  assert.equal(storeBot(custom, origin), custom);
});

test('image transport never follows a remote custom or Langflow connection', () => {
  const allowed = url => acceptsPhoto({ mode: 'custom', url }, origin);
  for (const url of ['http://localhost:3000', 'http://127.0.0.1:3000/chat']) assert.ok(allowed(url));
  for (const url of ['https://other.invalid/chat', 'http://localhost:3001', 'http://localhost:3000/other', 'invalid']) assert.ok(!allowed(url));
  assert.equal(acceptsPhoto({ mode: 'run', url: 'http://localhost:3000' }, origin), false);
});
