import test from 'node:test';
import assert from 'node:assert/strict';
import { istekCoz } from '../llm.mjs';

const env = { LLM_MODEL: 'test-modeli', LLM_API_KEY: 'test', LLM_BASE_URL: 'https://example.invalid/v1/' };
const bos = { ortam: null, butce: null, renk: null, kime: null, parca: null };
function yanit(istek, finish_reason = 'stop', refusal = null) {
  const message = { content: JSON.stringify(istek), refusal };
  return Response.json({ choices: [{ finish_reason, message }] });
}

test('model ayardan gelir, beş alan zorunlu ve nullable, strict şema dışında alan yok', async () => {
  const sonuc = { ...bos, ortam: 'ofis', parca: 'ayakkabı' };
  const mesaj = 'Ofis için 38 numara ayakkabı';
  const fetchImpl = async (url, options) => {
    assert.equal(url, 'https://example.invalid/v1/chat/completions');
    const body = JSON.parse(options.body);
    assert.equal(body.model, env.LLM_MODEL);
    assert.equal(body.messages[1].content, mesaj);
    assert.match(body.messages[0].content, /Söylenmeyen her alanı null/);
    assert.equal(body.response_format.type, 'json_schema');
    const { strict, schema } = body.response_format.json_schema;
    assert.equal(strict, true);
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, Object.keys(bos));
    for (const alan of schema.required) {
      assert.deepEqual(schema.properties[alan].type, [alan === 'butce' ? 'number' : 'string', 'null']);
    }
    return yanit(sonuc);
  };
  assert.deepEqual(await istekCoz(mesaj, { env, fetchImpl }), sonuc);
});

test('adres yalnızca LLM_BASE_URL üzerinden gelir ve sıfır TL null olmaz', async () => {
  const ayarlar = { ...env, LLM_BASE_URL: 'https://example.invalid/custom/v1' };
  const sonuc = { ...bos, butce: 0 };
  const fetchImpl = async (url, options) => {
    assert.equal(url, 'https://example.invalid/custom/v1/chat/completions');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, `Bearer ${env.LLM_API_KEY}`);
    assert.equal(options.redirect, 'error');
    return yanit(sonuc);
  };
  assert.deepEqual(await istekCoz('0 TL', { env: ayarlar, fetchImpl }), sonuc);
  await assert.rejects(istekCoz('0 TL', { env: { ...env, LLM_BASE_URL: '' }, fetchImpl: assert.fail }), /LLM_BASE_URL/);
});

test('model yoksa varsayılan seçilmez, ağ çağrısı yapılmaz', async () => {
  await assert.rejects(istekCoz('Merhaba', { env: { ...env, LLM_MODEL: '' }, fetchImpl: assert.fail }), /LLM_MODEL/);
});

test('eksik, fazladan, geçersiz veya sözde null alanlar reddedilir', async () => {
  for (const sonuc of [{}, { ...bos, ek: 1 }, { ...bos, butce: '38' }, { ...bos, butce: -1 }, { ...bos, renk: 'null' }]) {
    await assert.rejects(istekCoz('Kombin', { env, fetchImpl: async () => yanit(sonuc) }), /şemasına/);
  }
});

test('kesilen veya reddedilen yanıt başarılı sayılmaz, HTTP hata gövdesi sızmaz', async () => {
  for (const response of [yanit(bos, 'length'), yanit(bos, 'stop', 'ret')]) {
    await assert.rejects(istekCoz('Kombin', { env, fetchImpl: async () => response }), /tamamlanmış/);
  }
  await assert.rejects(istekCoz('Kombin', { env, fetchImpl: async () => new Response('özel bilgi', { status: 401 }) }),
    { message: 'İstek çözümleme başarısız: HTTP 401' });
});
