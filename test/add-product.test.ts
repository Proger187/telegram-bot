import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { finalizeAddProduct } from '../src/bot/handlers/dist-catalog.handler';
import { AddProductDraft } from '../src/bot/flows/add-product-draft';

// ---------------------------------------------------------------------------
// Minimal schema for add-product finalization
// ---------------------------------------------------------------------------
const SCHEMA = `
CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id      TEXT    NOT NULL UNIQUE,
  role       TEXT
);
CREATE TABLE distributors (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT    NOT NULL,
  commission_percent REAL    NOT NULL DEFAULT 5.0,
  is_active          INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE distributor_managers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id  INTEGER NOT NULL REFERENCES distributors(id),
  tg_id           TEXT    NOT NULL,
  is_active       INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE categories (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id INTEGER NOT NULL,
  name           TEXT    NOT NULL,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  is_active      INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE subcategories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL,
  name        TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE products (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id    INTEGER NOT NULL,
  category_id       INTEGER,
  subcategory_id    INTEGER,
  brand_id          INTEGER,
  name              TEXT    NOT NULL,
  sku               TEXT,
  barcode           TEXT,
  description       TEXT,
  volume            TEXT,
  weight            TEXT,
  alcohol_content   TEXT,
  pack_size         INTEGER,
  unit_price        REAL    NOT NULL DEFAULT 0,
  box_price         REAL,
  min_order_qty     INTEGER NOT NULL DEFAULT 1,
  stock_status      TEXT    NOT NULL DEFAULT 'in_stock',
  country_of_origin TEXT,
  image_url         TEXT,
  is_active         INTEGER NOT NULL DEFAULT 0,
  taste             TEXT,
  color             TEXT,
  expiry_days       INTEGER,
  created_at        TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE product_images (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  file_id     TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
`;

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  db.exec(SCHEMA);
  return db;
}

type SeedResult = {
  distributorId: number;
  categoryId: number;
  subcategoryId: number;
};

function seedDb(db: Database.Database): SeedResult {
  db.prepare(`INSERT INTO distributors (name) VALUES ('Test Dist')`).run();
  const distributorId = (db.prepare('SELECT id FROM distributors LIMIT 1').get() as { id: number }).id;

  db.prepare(`INSERT INTO categories (distributor_id, name) VALUES (?, 'Beverages')`).run(distributorId);
  const categoryId = (
    db.prepare('SELECT id FROM categories WHERE distributor_id = ?').get(distributorId) as { id: number }
  ).id;

  db.prepare(`INSERT INTO subcategories (category_id, name) VALUES (?, 'Juice')`).run(categoryId);
  const subcategoryId = (
    db.prepare('SELECT id FROM subcategories WHERE category_id = ?').get(categoryId) as { id: number }
  ).id;

  return { distributorId, categoryId, subcategoryId };
}

// Minimal mock context
function makeCtx(replies: string[] = []): any {
  return {
    from: { id: 999 },
    reply: async (text: string) => { replies.push(text); },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('finalizeAddProduct', () => {
  let db: Database.Database;
  let distributorId: number;
  let categoryId: number;
  let subcategoryId: number;

  beforeEach(() => {
    db = createTestDb();
    ({ distributorId, categoryId, subcategoryId } = seedDb(db));
  });

  it('inserts 1 product row with no photos', async () => {
    const ctx = makeCtx();
    const draft: AddProductDraft = {
      step: 'ap_done',
      name: 'Orange Juice',
      price: 50,
      min_qty: 1,
      category_id: categoryId,
      subcategory_id: subcategoryId,
      distributor_id: distributorId,
    };

    const botMock = { telegram: { sendMessage: async () => {} } } as any;
    await finalizeAddProduct(ctx, 999, draft, db, botMock);

    const products = db.prepare('SELECT * FROM products').all();
    expect(products).toHaveLength(1);

    const images = db.prepare('SELECT * FROM product_images').all();
    expect(images).toHaveLength(0);
  });

  it('inserts 1 product and N product_images rows', async () => {
    const ctx = makeCtx();
    const draft: AddProductDraft = {
      step: 'ap_done',
      name: 'Apple Juice',
      price: 45,
      min_qty: 2,
      category_id: categoryId,
      subcategory_id: subcategoryId,
      distributor_id: distributorId,
      photo_file_ids: ['fileId_A', 'fileId_B', 'fileId_C'],
    };

    const botMock = { telegram: { sendMessage: async () => {} } } as any;
    await finalizeAddProduct(ctx, 999, draft, db, botMock);

    const products = db.prepare('SELECT * FROM products').all() as { name: string }[];
    expect(products).toHaveLength(1);
    expect(products[0].name).toBe('Apple Juice');

    const images = db
      .prepare('SELECT file_id, sort_order FROM product_images ORDER BY sort_order')
      .all() as { file_id: string; sort_order: number }[];
    expect(images).toHaveLength(3);
    expect(images[0].file_id).toBe('fileId_A');
    expect(images[1].file_id).toBe('fileId_B');
    expect(images[2].file_id).toBe('fileId_C');
  });

  it('inserts product with correct unit_price and min_order_qty', async () => {
    const ctx = makeCtx();
    const draft: AddProductDraft = {
      step: 'ap_done',
      name: 'Grape Juice',
      description: 'Fresh grapes',
      price: 75.5,
      min_qty: 6,
      category_id: categoryId,
      subcategory_id: subcategoryId,
      distributor_id: distributorId,
      photo_file_ids: ['fileId_X'],
    };

    const botMock = { telegram: { sendMessage: async () => {} } } as any;
    await finalizeAddProduct(ctx, 999, draft, db, botMock);

    const p = db.prepare('SELECT unit_price, min_order_qty, description FROM products LIMIT 1').get() as {
      unit_price: number;
      min_order_qty: number;
      description: string;
    };
    expect(p.unit_price).toBe(75.5);
    expect(p.min_order_qty).toBe(6);
    expect(p.description).toBe('Fresh grapes');

    const images = db.prepare('SELECT COUNT(*) as cnt FROM product_images').get() as { cnt: number };
    expect(images.cnt).toBe(1);
  });
});
