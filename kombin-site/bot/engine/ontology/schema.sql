PRAGMA user_version = 1;

CREATE TABLE ontology_metadata (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
) STRICT;

-- Local copy of the exact source taxonomy type-label set. Aliases/hierarchy/rules
-- belonging to taxonomy are not duplicated here.
CREATE TABLE taxonomy_types (type TEXT PRIMARY KEY NOT NULL) STRICT;
CREATE TABLE catalog_colors (label TEXT PRIMARY KEY NOT NULL) STRICT;
CREATE TABLE catalog_categories (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES catalog_categories(id),
  label TEXT NOT NULL CHECK (length(label) > 0),
  path_json TEXT NOT NULL UNIQUE CHECK (json_type(path_json) = 'array')
) STRICT;

CREATE TABLE products (
  groupcode TEXT PRIMARY KEY NOT NULL,
  product_type TEXT NOT NULL REFERENCES taxonomy_types(type),
  category_id INTEGER NOT NULL REFERENCES catalog_categories(id),
  color TEXT NOT NULL REFERENCES catalog_colors(label),
  target_group TEXT NOT NULL CHECK (target_group IN ('kadin','erkek','unisex','cocuk')),
  age_group TEXT NOT NULL CHECK (age_group IN ('yetiskin', 'cocuk')),
  brand TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  catalog_season_label TEXT NOT NULL CHECK (catalog_season_label IN ('yaz','kis','mevsimlik','tum_sezon')),
  snapshot_price_k INTEGER NOT NULL CHECK (snapshot_price_k >= 0),
  snapshot_original_price_k INTEGER NOT NULL CHECK (snapshot_original_price_k >= snapshot_price_k),
  currency TEXT NOT NULL CHECK (currency = 'TRY'),
  image_path TEXT NOT NULL,
  product_url TEXT NOT NULL,
  catalog_modified_at TEXT NOT NULL
) STRICT;

CREATE TABLE variants (
  item_id TEXT PRIMARY KEY NOT NULL,
  groupcode TEXT NOT NULL REFERENCES products(groupcode),
  size TEXT NOT NULL CHECK (length(size) > 0),
  snapshot_in_stock INTEGER NOT NULL CHECK (snapshot_in_stock IN (0, 1)),
  snapshot_stock_count INTEGER NOT NULL CHECK (snapshot_stock_count >= 0),
  CHECK (snapshot_in_stock = (snapshot_stock_count > 0)),
  UNIQUE (groupcode, size)
) STRICT;

CREATE INDEX products_by_type_group_price
  ON products (product_type, target_group, age_group, snapshot_price_k, groupcode);
CREATE INDEX variants_snapshot_in_stock_by_size
  ON variants (size, groupcode) WHERE snapshot_in_stock = 1;

-- Directed rule, not a catalog observation or pair-level compatibility label.
CREATE TABLE styling_slot_policies (
  anchor_type TEXT NOT NULL REFERENCES taxonomy_types(type),
  position INTEGER NOT NULL CHECK (position IN (1, 2)),
  slot TEXT NOT NULL CHECK (length(slot) > 0),
  candidate_type TEXT NOT NULL REFERENCES taxonomy_types(type),
  source TEXT NOT NULL CHECK (length(source) > 0),
  effective_scope TEXT NOT NULL CHECK (length(effective_scope) > 0),
  PRIMARY KEY (anchor_type, position),
  UNIQUE (anchor_type, slot)
) STRICT;

CREATE VIEW product_snapshot AS
SELECT p.groupcode, p.product_type, p.category_id, p.color, p.target_group, p.age_group,
       p.name, p.brand, p.snapshot_price_k, p.snapshot_original_price_k, p.currency,
       count(v.item_id) AS variant_count,
       max(v.snapshot_in_stock) AS snapshot_in_stock,
       sum(v.snapshot_stock_count) AS snapshot_stock_count
FROM products p JOIN variants v USING (groupcode)
GROUP BY p.groupcode;
