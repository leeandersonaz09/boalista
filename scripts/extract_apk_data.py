import glob
import json
import os
import sqlite3
import zipfile

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
APK_PATH = r'E:\APPSCLONE\boalista-2-1-7.apk'
DB_CHUNKS_GLOB = r'E:\APPSCLONE\apk_extract\assets\db\x*'

ASSETS_DIR = os.path.join(BASE_DIR, 'assets')
DB_OUT_PATH = os.path.join(ASSETS_DIR, 'db', 'boalista_original.db')
CATALOG_OUT_PATH = os.path.join(BASE_DIR, 'src', 'data', 'apkCatalog.json')

ASSET_MAP = {
    'res/drawable-xxhdpi-v4/icon.png': os.path.join(ASSETS_DIR, 'icon.png'),
    'res/drawable-hdpi-v4/notification_icon.png': os.path.join(ASSETS_DIR, 'notification-icon.png'),
    'res/drawable-hdpi-v4/about_logo.png': os.path.join(ASSETS_DIR, 'splash.png'),
    'res/drawable-xxxhdpi-v4/boalista_logo.png': os.path.join(ASSETS_DIR, 'images', 'boalista_logo.png'),
    'res/drawable-xhdpi-v4/price_source_boalista.png': os.path.join(ASSETS_DIR, 'images', 'price_source_boalista.png'),
    'res/drawable-xhdpi-v4/price_source_deal.png': os.path.join(ASSETS_DIR, 'images', 'price_source_deal.png'),
    'res/drawable-xhdpi-v4/price_source_user.png': os.path.join(ASSETS_DIR, 'images', 'price_source_user.png'),
    'res/drawable-hdpi-v4/no_photo.png': os.path.join(ASSETS_DIR, 'images', 'no_photo.png'),
    'res/drawable-hdpi-v4/scan_header.png': os.path.join(ASSETS_DIR, 'images', 'scan_header.png'),
    'assets/EAN-13.ttf': os.path.join(ASSETS_DIR, 'fonts', 'EAN-13.ttf'),
    'assets/Roboto-Regular.ttf': os.path.join(ASSETS_DIR, 'fonts', 'Roboto-Regular.ttf'),
    'assets/Roboto-Bold.ttf': os.path.join(ASSETS_DIR, 'fonts', 'Roboto-Bold.ttf'),
    'assets/Roboto-Medium.ttf': os.path.join(ASSETS_DIR, 'fonts', 'Roboto-Medium.ttf'),
    'res/raw/beep.ogg': os.path.join(ASSETS_DIR, 'sounds', 'beep.ogg'),
    'res/raw/pop.ogg': os.path.join(ASSETS_DIR, 'sounds', 'pop.ogg'),
    'assets/disclaimer.html': os.path.join(ASSETS_DIR, 'html', 'disclaimer.html'),
    'assets/privacy.html': os.path.join(ASSETS_DIR, 'html', 'privacy.html'),
    'assets/boalista.css': os.path.join(ASSETS_DIR, 'css', 'boalista.css'),
}


def assemble_original_db():
    chunks = sorted(glob.glob(DB_CHUNKS_GLOB))
    if not chunks:
        raise FileNotFoundError(f'No DB chunks found matching {DB_CHUNKS_GLOB}')
    os.makedirs(os.path.dirname(DB_OUT_PATH), exist_ok=True)
    with open(DB_OUT_PATH, 'wb') as out_f:
        for chunk in chunks:
            with open(chunk, 'rb') as in_f:
                out_f.write(in_f.read())
    size = os.path.getsize(DB_OUT_PATH)
    print(f'Assembled {len(chunks)} chunks into {DB_OUT_PATH} ({size} bytes)')


def extract_apk_assets():
    with zipfile.ZipFile(APK_PATH, 'r') as zf:
        for src_name, dst_path in ASSET_MAP.items():
            os.makedirs(os.path.dirname(dst_path), exist_ok=True)
            with open(dst_path, 'wb') as out_f:
                out_f.write(zf.read(src_name))
            print(f'Extracted {src_name} -> {dst_path}')


def export_catalog_json():
    conn = sqlite3.connect(DB_OUT_PATH)
    cur = conn.cursor()

    categories = cur.execute(
        '''
        SELECT category_id, category_parent_category_id, category_name
        FROM categories
        ORDER BY category_id
        '''
    ).fetchall()

    measure_units = cur.execute(
        '''
        SELECT meausure_unit_id, meausure_unit_abbreviation, meausure_unit_name
        FROM measure_units
        ORDER BY meausure_unit_id
        '''
    ).fetchall()

    shoplist_icons = cur.execute(
        '''
        SELECT shoplist_icon_id, shoplist_icon_name, shoplist_icon_icon_url
        FROM shoplist_icons
        ORDER BY shoplist_icon_id
        '''
    ).fetchall()

    products = cur.execute(
        '''
        SELECT
            p.product_id,
            COALESCE(p.product_type, 0),
            p.product_hashed_barcode,
            COALESCE(p.product_name, ''),
            COALESCE(p.product_pricing_measure_unit_id, 4),
            COALESCE(p.product_pricing_quantity, 1),
            COALESCE(ptc.product_on_topmostcategory_category_id, poc.product_on_category_category_id, 75) AS cat_id
        FROM products p
        LEFT JOIN products_on_topmostcategories ptc
            ON ptc.product_on_topmostcategory_product_id = p.product_id
        LEFT JOIN product_on_category poc
            ON poc.product_on_category_product_id = p.product_id
        GROUP BY p.product_id
        ORDER BY p.product_id
        '''
    ).fetchall()

    conn.close()

    payload = {
        'version': '2.1.7',
        'categories': [
            [row[0], row[1], row[2]]
            for row in categories
        ],
        'measureUnits': [
            [row[0], row[1], row[2]]
            for row in measure_units
        ],
        'shoplistIcons': [
            [row[0], row[1], row[2]]
            for row in shoplist_icons
        ],
        'products': [
            [row[0], row[1], row[2], row[3], row[4], row[5], row[6]]
            for row in products
        ],
    }

    os.makedirs(os.path.dirname(CATALOG_OUT_PATH), exist_ok=True)
    with open(CATALOG_OUT_PATH, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False, separators=(',', ':'))

    size_mb = os.path.getsize(CATALOG_OUT_PATH) / (1024 * 1024)
    print(
        f'Exported {len(products)} products, {len(categories)} categories, '
        f'{len(shoplist_icons)} icons, {len(measure_units)} measure units '
        f'to {CATALOG_OUT_PATH} ({size_mb:.2f} MB)'
    )


if __name__ == '__main__':
    assemble_original_db()
    extract_apk_assets()
    export_catalog_json()
