import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { aliasKey } from './taxonomy/definitions.mjs';

const local = new URL('../../../../.kivrim-fashionclip-local/', import.meta.url);
const python = fileURLToPath(new URL('.venv/bin/python', local));
const script = fileURLToPath(new URL('./encode.py', import.meta.url));
const format = 'fashion-clip:7e3ba62ce16b379a1ab479346b66f192e76f51b7:pil-rgb:clip-image-processor:fp32-unit-v1';
const unavailable = () => new Error('Görsel arama kullanılamıyor.');
const badImage = () => Object.assign(new Error('Geçersiz görsel.'), { code: 'BAD_IMAGE' });
let encoding = false;

// One disposable CPU worker at a time; don't queue uploads or inherit server secrets.
async function encode(image) {
  if (!Buffer.isBuffer(image) || !image.length || image.length > 6 * 1024 * 1024) throw badImage();
  if (encoding) throw unavailable();
  encoding = true;
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile(python, ['-I', '-B', script], {
        env: { HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1' },
        encoding: 'buffer', timeout: 15_000, killSignal: 'SIGKILL', maxBuffer: 8192,
      }, (error, output) => {
        if (error) reject(error.code === 65 ? badImage() : unavailable());
        else resolve(output);
      });
      // A killed worker can close the pipe early; execFile reports its exit above.
      child.stdin.on('error', () => {});
      child.stdin.end(image);
    });
  } finally { encoding = false; }
}

function vector(bytes) {
  if (bytes?.byteLength !== 2048) throw unavailable();
  const values = new Float32Array(bytes.buffer, bytes.byteOffset, 512);
  let norm = 0;
  for (let i = 0; i < values.length; i++) norm += values[i] ** 2;
  if (!(Math.abs(norm - 1) < 0.001)) throw unavailable();
  return values;
}

function cosine(ref, bytes) {
  const other = vector(bytes);
  let dot = 0;
  for (let i = 0; i < ref.length; i++) dot += ref[i] * other[i];
  return dot;
}

// Infer type before applying price/size/color filters, even from an exact match.
function nearest(index, ref) {
  let best = -Infinity, code;
  for (const row of index.prepare('SELECT code, embedding FROM embeddings').iterate()) {
    const score = cosine(ref, row.embedding);
    if (score > best || (score === best && row.code < code)) {
      best = score;
      code = row.code;
    }
  }
  if (!code) throw unavailable();
  return code;
}

// Snapshot filters only: the caller must revalidate the ordered codes with B.
export async function visualSearch({ image, code, type, group, color, size, maxK, exclude = [], describe, describeOnly = false }) {
  if ((image == null) === (code == null) || (maxK != null && !Number.isSafeInteger(maxK))) throw unavailable();
  const upload = image == null ? null : await encode(image);
  const index = new DatabaseSync(process.env.KIVRIM_EMBEDDINGS || new URL('output/embeddings.sqlite', local), { readOnly: true });
  let catalog;
  try {
    if (index.prepare('SELECT format FROM metadata').get()?.format !== format) throw unavailable();
    catalog = new DatabaseSync(new URL('./ontology/ontology.sqlite', import.meta.url), { readOnly: true });
    const lookup = index.prepare('SELECT embedding, img_sha256 FROM embeddings WHERE code=?');
    const source = upload ? null : lookup.get(code);
    if (!upload && !source) return [];
    const ref = vector(upload ?? source.embedding);
    const hash = upload ? createHash('sha256').update(image).digest('hex') : source.img_sha256;
    let age;
    if (!upload || type == null || describe) {
      const origin = catalog.prepare('SELECT product_type, target_group, age_group, color FROM products WHERE groupcode=?')
        .get(code ?? nearest(index, ref));
      if (!origin) throw unavailable();
      if (!upload) {
        if ((type != null && type !== origin.product_type) || (group != null && group !== origin.target_group)) return [];
        group = origin.target_group;
        age = origin.age_group;
      }
      type ??= origin.product_type;
      if (upload && describe) {
        // Only coarse traits survive this request. A neighbor is not the user's SKU.
        group ??= origin.target_group;
        describe({ type, group, color: origin.color });
        if (describeOnly) return [];
      }
    }

    const candidates = catalog.prepare(`SELECT p.groupcode, p.color FROM products p
      WHERE p.product_type = :type AND (:target IS NULL OR p.target_group = :target)
        AND (:age IS NULL OR p.age_group = :age) AND (:price IS NULL OR p.snapshot_price_k <= :price)
        AND EXISTS (SELECT 1 FROM variants v WHERE v.groupcode = p.groupcode
          AND v.snapshot_in_stock = 1 AND (:size IS NULL OR v.size = :size))`);
    const rows = candidates.iterate({ type, target: group ?? null, age: age ?? null, price: maxK ?? null, size: size ?? null });
    const ranked = [];
    for (const row of rows) {
      const key = aliasKey(row.color);
      if (row.groupcode === code || (color != null && key !== color) || exclude.includes(key)) continue;
      const other = lookup.get(row.groupcode);
      if (!other || other.img_sha256 === hash) continue;
      const score = cosine(ref, other.embedding);
      // A high-quality JPEG re-encode can change bytes but still score ~0.9995.
      if (score < 0.999) ranked.push({ code: row.groupcode, score });
    }
    ranked.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
    return ranked.slice(0, 40).map(item => item.code);
  } finally {
    catalog?.close();
    index.close();
  }
}
