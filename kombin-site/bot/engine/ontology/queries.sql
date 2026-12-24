-- Yerel anlık görüntü. Bu dosya canlı stok, kesin kombin veya sepet önerisi üretmez.
PRAGMA integrity_check;
PRAGMA foreign_key_check;

SELECT (SELECT count(*) FROM products) AS products,
       (SELECT count(*) FROM variants) AS variants,
       (SELECT count(*) FROM taxonomy_types) AS raw_types,
       (SELECT count(*) FROM catalog_categories WHERE parent_id IS NOT NULL) AS non_root_category_nodes,
       (SELECT count(*) FROM product_snapshot WHERE snapshot_in_stock = 1) AS snapshot_stocked_products,
       (SELECT count(*) FROM variants WHERE snapshot_in_stock = 1) AS snapshot_stocked_variants;

-- Ürünsüz tip ve varyantsız ürün beklenmez; iki sorgu da boş olmalı.
SELECT type FROM taxonomy_types EXCEPT SELECT product_type FROM products;
SELECT groupcode FROM products EXCEPT SELECT groupcode FROM variants;

-- Ürün stok özeti ile istenen bedeni ayır: örnekte ürün var, 36 numara yok.
SELECT p.groupcode, p.snapshot_in_stock AS any_size_snapshot_stock,
       v.size, v.snapshot_in_stock AS exact_size_snapshot_stock
FROM product_snapshot p JOIN variants v USING (groupcode)
WHERE p.groupcode = 'MP44189' AND v.size = '36';

-- Elbise politikası kataloğun doğal bir ilişkisi değil; kaynağı ve kapsamı ayrı.
SELECT anchor_type, position, slot, candidate_type, source, effective_scope
FROM styling_slot_policies ORDER BY anchor_type, position;

-- Pilot kadın/yetişkin için örnek ön eleme: 38 ayakkabı, Standart kolye,
-- siyah hariç, her slotta en ucuz 12. Bu iki bağımsız liste; toplam bütçeyi,
-- renk kuralını, sabit ve tek değişimi uygulayan son kombin araması değildir.
WITH candidates AS (
  SELECT policy.position, policy.slot, p.groupcode, v.item_id, v.size, p.color, p.snapshot_price_k,
         row_number() OVER (PARTITION BY policy.position ORDER BY p.snapshot_price_k, p.groupcode) AS rank
  FROM styling_slot_policies policy
  JOIN products p ON p.product_type = policy.candidate_type
  JOIN variants v ON v.groupcode = p.groupcode
  WHERE policy.anchor_type = 'Elbise'
    AND p.target_group = 'kadin' AND p.age_group = 'yetiskin'
    AND p.color <> 'Siyah' AND v.snapshot_in_stock = 1
    AND v.size = CASE policy.slot WHEN 'footwear' THEN '38' WHEN 'jewelry' THEN 'Standart' END
)
SELECT slot, groupcode, item_id, size, color, snapshot_price_k
FROM candidates WHERE rank <= 12 ORDER BY position, rank;
