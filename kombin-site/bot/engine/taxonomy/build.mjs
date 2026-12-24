import { mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadCatalogs, profile } from './catalog.mjs';
import { aliasKey, ambiguousPhrases, lexicalAliases, pilot, slots } from './definitions.mjs';

export const databasePath = fileURLToPath(new URL('./taxonomy.sqlite', import.meta.url));

const schema = `
PRAGMA user_version = 1;
CREATE TABLE taxonomy_meta (key TEXT PRIMARY KEY NOT NULL, value INTEGER NOT NULL) STRICT;
CREATE TABLE taxonomy_sources (
  source TEXT PRIMARY KEY NOT NULL, path TEXT NOT NULL, records INTEGER NOT NULL,
  products INTEGER NOT NULL, variants INTEGER NOT NULL
) STRICT;
CREATE TABLE taxonomy_types (
  type TEXT PRIMARY KEY NOT NULL CHECK (length(trim(type)) > 0),
  master_products INTEGER NOT NULL, csv_products INTEGER NOT NULL,
  csv_variants INTEGER NOT NULL, site_products INTEGER NOT NULL,
  CHECK (master_products + csv_products > 0)
) STRICT;
CREATE TABLE taxonomy_type_coverage (
  source TEXT NOT NULL REFERENCES taxonomy_sources(source),
  state TEXT NOT NULL CHECK (state IN ('present', 'absent', 'blank', 'non_text')),
  records INTEGER NOT NULL CHECK (records >= 0), PRIMARY KEY (source, state)
) STRICT;
CREATE VIEW taxonomy_missing_types AS
  SELECT source, state, records FROM taxonomy_type_coverage WHERE state <> 'present';
CREATE TABLE taxonomy_values (
  source TEXT NOT NULL REFERENCES taxonomy_sources(source), dimension TEXT NOT NULL, value TEXT NOT NULL,
  records INTEGER NOT NULL CHECK (records > 0), PRIMARY KEY (source, dimension, value)
) STRICT;
CREATE TABLE taxonomy_quality (
  source TEXT NOT NULL REFERENCES taxonomy_sources(source), dimension TEXT NOT NULL, state TEXT NOT NULL,
  records INTEGER NOT NULL CHECK (records > 0), PRIMARY KEY (source, dimension, state)
) STRICT;
CREATE TABLE taxonomy_checks (
  name TEXT PRIMARY KEY NOT NULL, compared INTEGER NOT NULL,
  mismatches INTEGER NOT NULL CHECK (mismatches BETWEEN 0 AND compared)
) STRICT;
CREATE TABLE taxonomy_type_sizes (
  type TEXT NOT NULL REFERENCES taxonomy_types(type), gender TEXT NOT NULL,
  size TEXT NOT NULL, family TEXT NOT NULL, variants INTEGER NOT NULL,
  PRIMARY KEY (type, gender, size)
) STRICT;
CREATE TABLE taxonomy_type_audiences (
  type TEXT NOT NULL REFERENCES taxonomy_types(type), gender TEXT NOT NULL, age_group TEXT NOT NULL,
  products INTEGER NOT NULL, variants INTEGER NOT NULL, three_source_products INTEGER NOT NULL,
  CHECK (three_source_products BETWEEN 0 AND products), PRIMARY KEY (type, gender, age_group)
) STRICT;
CREATE TABLE taxonomy_slots (
  slot TEXT PRIMARY KEY NOT NULL, label TEXT NOT NULL
) STRICT;
CREATE TABLE taxonomy_slot_types (
  slot TEXT NOT NULL REFERENCES taxonomy_slots(slot), type TEXT NOT NULL REFERENCES taxonomy_types(type),
  source TEXT NOT NULL, confidence TEXT NOT NULL, PRIMARY KEY (slot, type), UNIQUE (type)
) STRICT;
CREATE TABLE taxonomy_aliases (
  alias_key TEXT NOT NULL, type TEXT NOT NULL REFERENCES taxonomy_types(type),
  alias TEXT NOT NULL, source TEXT NOT NULL, confidence TEXT NOT NULL, note TEXT NOT NULL,
  PRIMARY KEY (alias_key, type)
) STRICT;
CREATE TABLE taxonomy_ambiguous_phrases (
  alias_key TEXT PRIMARY KEY NOT NULL, phrase TEXT NOT NULL, note TEXT NOT NULL
) STRICT;
CREATE TABLE taxonomy_anchor_policies (
  id TEXT NOT NULL, anchor_type TEXT NOT NULL REFERENCES taxonomy_types(type),
  position INTEGER NOT NULL CHECK (position > 0), slot TEXT NOT NULL, candidate_type TEXT NOT NULL,
  source TEXT NOT NULL, effective_scope TEXT NOT NULL, confidence TEXT NOT NULL,
  PRIMARY KEY (id, position), FOREIGN KEY (slot, candidate_type) REFERENCES taxonomy_slot_types(slot, type)
) STRICT;
`;

export function writeTaxonomy(db, data) {
  db.exec('PRAGMA foreign_keys = ON; BEGIN');
  try {
    db.exec(schema);
    // SQL şeması sabit; katalog değerlerinin tamamı parametre ile bağlanır.
    function insert(table, rows, width) {
      const st = db.prepare(`INSERT INTO ${table} VALUES (${Array(width).fill('?').join(',')})`);
      for (const row of rows) st.run(...row);
    }
    insert('taxonomy_meta', [['three_source_product_overlap', data.overlap]], 2);
    insert('taxonomy_sources', data.sources, 5);
    insert('taxonomy_types', data.typeCounts, 5);
    insert('taxonomy_type_coverage', data.typeCoverage, 3);
    insert('taxonomy_values', data.values, 4);
    insert('taxonomy_quality', data.quality, 4);
    insert('taxonomy_checks', data.checks, 3);
    insert('taxonomy_type_sizes', data.sizes, 5);
    insert('taxonomy_type_audiences', data.audiences, 6);
    insert('taxonomy_slots', slots.map(([slot, label]) => [slot, label]), 2);
    const types = new Set(data.typeCounts.map(([type]) => type));
    const slotRows = slots.flatMap(([slot, , names]) => names.filter((type) => types.has(type))
      .map((type) => [slot, type, 'C: el ile yazılmış ürün yuvası sınıflaması v1', 'human_classification']));
    insert('taxonomy_slot_types', slotRows, 4);
    const ambiguous = ambiguousPhrases.map(([phrase, note]) => [aliasKey(phrase), phrase, note]);
    insert('taxonomy_ambiguous_phrases', ambiguous, 3);
    const excluded = new Set(ambiguous.map(([k]) => k));
    const exactLabels = [...types].map((type) => [aliasKey(type), type, type, 'catalog.product_type', 'observed_label', 'Etiket aynen saklanır.']);
    const human = lexicalAliases.filter(([type, alias]) => types.has(type) && !excluded.has(aliasKey(alias)))
      .map(([type, alias, note]) => [aliasKey(alias), type, alias, 'C: Türkçe tip sözlüğü v1', 'human_lexical_unvalidated', note]);
    insert('taxonomy_aliases', [...exactLabels, ...human], 6);

    const scope = `${pilot.gender}/${pilot.ageGroup}`;
    const hasAudience = (type) => data.audiences.some(([t, gender, age, , , verified]) =>
      type === t && pilot.gender === gender && pilot.ageGroup === age && verified > 0);
    const publish = hasAudience(pilot.anchor) && pilot.targets.every(([slot, type]) =>
      hasAudience(type) && slotRows.some(([s, t]) => s === slot && t === type));
    const edges = publish ? pilot.targets.map(([slot, target], i) => [
      pilot.id, pilot.anchor, i + 1, slot, target, pilot.provenance, scope, pilot.confidence,
    ]) : [];
    insert('taxonomy_anchor_policies', edges, 8);
    insert('taxonomy_meta', [['pilot_policy_enabled', Number(publish)]], 2);
    db.exec('COMMIT');
    return { typeCount: types.size, slotCount: slots.length, classifiedTypes: slotRows.length, aliasCount: exactLabels.length + human.length, policyEdges: edges.length };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function verifyDatabase(db) {
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').all().length !== 0) {
    throw new Error('Taksonomi SQLite bütünlük denetimi başarısız.');
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const data = profile(loadCatalogs());
  const dir = mkdtempSync(fileURLToPath(new URL('./.taxonomy-build-', import.meta.url)));
  const output = join(dir, 'taxonomy.sqlite');
  try {
    const db = new DatabaseSync(output);
    let summary;
    try {
      summary = writeTaxonomy(db, data);
      verifyDatabase(db);
    } finally {
      db.close();
    }
    renameSync(output, databasePath);
    console.log(JSON.stringify({
      database: databasePath,
      sources: data.sources.map(([source, , records, products, variants]) => ({ source, records, products, variants })),
      threeSourceProductOverlap: data.overlap,
      ...summary,
      checks: data.checks.length,
      differences: data.checks.filter(([, , n]) => n > 0),
      integrity: 'ok',
    }, null, 2));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
