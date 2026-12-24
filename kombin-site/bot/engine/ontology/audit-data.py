"""Read local fixtures and print schema/coverage counts only. Writes no files."""

import argparse
from collections import Counter
import csv
from datetime import datetime
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[4]
BOOLEAN_FIELDS = {'email_optin', 'sms_optin', 'whatsapp_optin', 'gdpr_optin', 'cart_abandoned'}
NUMBER_FIELDS = {'age', 'last_abandoned_cart_amount', 'last_purchase_amount'}


def load_json(path):
    with path.open(encoding='utf-8') as source:
        return json.load(source)


def convert_user(field, value):
    if value == '':
        return None
    if field in BOOLEAN_FIELDS:
        return value == '1'
    if field in NUMBER_FIELDS:
        return float(value)
    if field == 'cart_items':
        return json.loads(value)
    return value


def profile_audit(root, products):
    users = load_json(root / 'data/users/users.json')
    indexed = {u['user_id']: u for u in users}
    csv_ids = set()
    field_mismatches = Counter()
    with (root / 'data/users/users.csv').open(encoding='utf-8-sig', newline='') as source:
        csv_rows = csv.DictReader(source)
        user_fields = list(csv_rows.fieldnames)
        user_rows = 0
        for row in csv_rows:
            user_rows += 1
            uid = row['user_id']
            csv_ids.add(uid)
            if uid in indexed:
                for field in user_fields:
                    if field not in indexed[uid] or convert_user(field, row[field]) != indexed[uid][field]:
                        field_mismatches[field] += 1
    last_seen = [u['last_visited_product_id'] for u in users if u['last_visited_product_id']]
    demos = load_json(root / 'kombin-site/site/public/demo-users.json')
    demo_fields = sorted({field for u in demos for field in u})
    return set(indexed), {
        'json_rows': len(users), 'csv_rows': user_rows, 'csv_fields': user_fields,
        'json_field_count': len({field for u in users for field in u}),
        'json_unique_ids': len(indexed), 'csv_unique_ids': len(csv_ids),
        'json_only_ids': len(indexed.keys() - csv_ids), 'csv_only_ids': len(csv_ids - indexed.keys()),
        'field_mismatches_on_common_ids': field_mismatches,
        'last_product_reference_rows': len(last_seen),
        'last_product_reference_rows_in_catalog': sum(code in products for code in last_seen),
        'consent_field_present_count': sum(u.get('gdpr_optin') is not None for u in users),
        'demo_rows': len(demos), 'demo_fields': demo_fields,
        'demo_distinct_ids': len({u['user_id'] for u in demos}),
        'demo_rows_in_users_json': sum(u['user_id'] in indexed for u in demos),
        'demo_rows_equal_to_projection': sum(
            u['user_id'] in indexed and all(k in indexed[u['user_id']] and indexed[u['user_id']][k] == v for k, v in u.items())
            for u in demos
        ),
    }


def events_audit(path, users, products):
    variants = {v['item_id']: (p['groupcode'], v['size']) for p in products.values() for v in p['sizes']}
    counts, names = Counter(), Counter()
    ids, user_ids, order_keys, purchases, returns = set(), set(), set(), set(), set()
    first = last = previous = None
    with path.open(encoding='utf-8-sig', newline='') as source:
        rows = csv.DictReader(source)
        for row in rows:
            counts['rows'] += 1
            ids.add(row['event_id'])
            user_ids.add(row['user_id'])
            names[row['event_name']] += 1
            time = datetime.fromisoformat(row['timestamp'])
            counts['time_order_violations'] += previous is not None and time < previous
            first = time if first is None else min(first, time)
            last = time if last is None else max(last, time)
            previous = time
            counts['unknown_user_rows'] += row['user_id'] not in users
            code, item = row['product_id'], row['item_id']
            if code:
                counts['product_ref_rows'] += 1
                counts['unknown_product_ref_rows'] += code not in products
            if item:
                counts['variant_ref_rows'] += 1
                counts['unknown_variant_ref_rows'] += item not in variants
                counts['variant_product_size_mismatch_rows'] += item in variants and variants[item] != (code, row['size'])
            order = (row['user_id'], row['event_group_id'])
            line = (*order, code, item)
            if row['event_name'] == 'purchase':
                order_keys.add(order)
                purchases.add(line)
                counts['purchase_gift_rows'] += row['is_gift'] == '1'
            if row['event_name'] == 'order_return':
                returns.add(line)
        counts.update(unique_event_ids=len(ids), distinct_event_users=len(user_ids),
                      purchase_orders=len(order_keys), return_lines_matched_to_purchase=len(returns & purchases),
                      return_lines_without_matching_purchase=len(returns - purchases),
                      returned_orders=len({line[:2] for line in returns}))
        return {'columns': rows.fieldnames, 'first_day': first.date().isoformat() if first else None,
                'last_day': last.date().isoformat() if last else None, 'counts': counts, 'by_event_name': names}


def product_audit(root, products):
    types = Counter(p['product_type'] for p in products.values())
    stock = {p['groupcode'] for p in products.values() if p['in_stock']}
    media = {p['image'].removeprefix('/urunler/') for p in products.values()}
    catalog_counts = Counter()
    with (root / 'data/catalog/catalog.csv').open(encoding='utf-8-sig', newline='') as source:
        for row in csv.DictReader(source):
            catalog_counts['csv_rows'] += 1
            catalog_counts['fabric_nonempty'] += bool(row['product_attributes.fabric'])
            catalog_counts['material_nonempty'] += bool(row['product_attributes.material'])
    asset_counts = {}
    for rel in ('data/catalog/images', 'kombin-site/site/public/urunler'):
        directory = root / rel
        files = {f.name for f in directory.iterdir() if f.is_file() and f.suffix == '.webp'} if directory.is_dir() else set()
        asset_counts[rel] = {'directory_present': directory.is_dir(), 'webp_files': len(files),
                             'matching_catalog_paths': len(media & files)}
    return {'products': len(products), 'variant_rows': sum(len(p['sizes']) for p in products.values()),
            'products_in_snapshot_stock': len(stock), 'variants_in_snapshot_stock': sum(v['in_stock'] for p in products.values() for v in p['sizes']),
            'distinct_category_paths': len({tuple(p['category']) for p in products.values()}),
            'distinct_colors': len({p['color'] for p in products.values()}),
            'distinct_brands': len({p['brand'] for p in products.values()}),
            'distinct_product_types': len(types), 'candidate_type_counts': {k: types[k] for k in ('Elbise', 'Ayakkabı', 'Kolye')},
            'distinct_catalog_image_paths': len(media), 'assets': asset_counts, **catalog_counts}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    root = parser.parse_args().root
    catalog = load_json(root / 'data/catalog/catalog.json')
    products = {p['groupcode']: p for p in catalog}
    users, profile = profile_audit(root, products)
    print(json.dumps({'products': product_audit(root, products), 'users': profile,
                      'events': events_audit(root / 'data/users/events.csv', users, products)}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
