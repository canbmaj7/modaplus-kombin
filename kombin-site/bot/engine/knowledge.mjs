import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { pilot } from './taxonomy/definitions.mjs';

// Catalog policy and demographics only. Neither SQLite snapshot authorizes a sale.
export function openKnowledge() {
  const taxonomy = new DatabaseSync(new URL('./taxonomy/taxonomy.sqlite', import.meta.url), { readOnly: true });
  let ontology;
  try {
    ontology = new DatabaseSync(new URL('./ontology/ontology.sqlite', import.meta.url), { readOnly: true });
    const scope = `${pilot.gender}/${pilot.ageGroup}`;
    const targets = taxonomy.prepare(`SELECT slot, candidate_type FROM taxonomy_anchor_policies
      WHERE id=? AND anchor_type=? AND effective_scope=? ORDER BY position`).all(pilot.id, pilot.anchor, scope);
    const edges = ontology.prepare(`SELECT slot, candidate_type FROM styling_slot_policies
      WHERE anchor_type=? AND effective_scope=? ORDER BY position`).all(pilot.anchor, scope);
    if (JSON.stringify(targets) !== JSON.stringify(edges) ||
        JSON.stringify(edges.map(e => [e.slot, e.candidate_type])) !== JSON.stringify(pilot.targets)) {
      throw new Error('Pilot politikaları uyuşmuyor.');
    }
    const product = ontology.prepare('SELECT product_type, target_group, age_group FROM products WHERE groupcode=?');
    return {
      targets: edges.map(e => [e.slot, e.candidate_type]),
      age(p) {
        const row = product.get(p.groupcode);
        if (!row || row.product_type !== p.product_type || row.target_group !== p.gender) return null;
        return row.age_group;
      },
      close() { taxonomy.close(); ontology.close(); },
    };
  } catch (error) {
    taxonomy.close(); ontology?.close(); throw error;
  }
}

const format = 'fashion-clip:7e3ba62ce16b379a1ab479346b66f192e76f51b7:pil-rgb:clip-image-processor:fp32-unit-v1';
const defaultIndex = new URL('../../../../.kivrim-fashionclip-local/output/embeddings.sqlite', import.meta.url);

// Optional local artifact; a missing index never produces a fabricated similarity.
export function openVision(path = process.env.KIVRIM_EMBEDDINGS || defaultIndex) {
  if (!existsSync(path)) return null;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare('SELECT format FROM metadata').get()?.format !== format) throw new Error('Vektör biçimi uyumsuz.');
    const read = db.prepare('SELECT embedding FROM embeddings WHERE code=?');
    function vector(code) {
      const blob = read.get(code)?.embedding;
      if (blob?.byteLength !== 2048) return null;
      const values = new Float32Array(blob.slice().buffer);
      let norm = 0;
      for (const x of values) norm += x * x;
      return Math.abs(norm - 1) < 0.001 ? values : null;
    }
    return {
      size: db.prepare('SELECT count(*) n FROM embeddings').get().n,
      compareTo(code) {
        const ref = vector(code);
        return candidate => {
          const other = ref && vector(candidate);
          if (!other) return null;
          let dot = 0;
          for (let i = 0; i < ref.length; i++) dot += ref[i] * other[i];
          return Math.max(-1, Math.min(1, dot));
        };
      },
      close() { db.close(); },
    };
  } catch (error) { db.close(); throw error; }
}
