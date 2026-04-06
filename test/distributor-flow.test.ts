/**
 * Integration tests for the distributor manager flow:
 * registration → approval → product add (including inline category creation).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import {
  handleDistCatalog,
  handleAddProductText,
  handleDistCatalogCallback,
  handleAddProductPhoto,
} from '../src/bot/handlers/dist-catalog.handler';
import { addProductDrafts } from '../src/bot/flows/add-product-draft';

// ---------------------------------------------------------------------------
// Minimal schema mirroring prod tables used by the flow under test
// ---------------------------------------------------------------------------
const SCHEMA = `
CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id      TEXT    NOT NULL UNIQUE,
  username   TEXT,
  role       TEXT,
  full_name  TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE distributors (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT    NOT NULL,
  commission_percent REAL    NOT NULL DEFAULT 5.0,
  is_active          INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE distributor_managers (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id INTEGER NOT NULL REFERENCES distributors(id),
  tg_id          TEXT    NOT NULL UNIQUE,
  full_name      TEXT,
  phone          TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE distributor_applications (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id         TEXT NOT NULL UNIQUE,
  full_name     TEXT,
  company       TEXT,
  phone         TEXT,
  distributor_id INTEGER REFERENCES distributors(id),
  status        TEXT NOT NULL DEFAULT 'pending'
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
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id INTEGER NOT NULL,
  category_id    INTEGER,
  subcategory_id INTEGER,
  brand_id       INTEGER,
  name           TEXT    NOT NULL,
  sku            TEXT,
  barcode        TEXT,
  description    TEXT,
  volume         TEXT,
  weight         TEXT,
  alcohol_content TEXT,
  pack_size      INTEGER,
  unit_price     REAL    NOT NULL DEFAULT 0,
  box_price      REAL,
  min_order_qty  INTEGER NOT NULL DEFAULT 1,
  stock_status   TEXT    NOT NULL DEFAULT 'in_stock',
  country_of_origin TEXT,
  image_url      TEXT,
  is_active      INTEGER NOT NULL DEFAULT 0,
  taste          TEXT,
  color          TEXT,
  expiry_days    INTEGER,
  created_at     TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE product_images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  file_id    TEXT    NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
`;

function createDb(): Database.Database {
  const db = new Database(':memory:');
  db.exec(SCHEMA);
  return db;
}

// Seed an approved distributor manager — mirrors what admin approval does
function seedApprovedManager(db: Database.Database, tgId: number): { distributorId: number } {
  db.prepare(`INSERT INTO users (tg_id, role) VALUES (?, 'distributor_manager')`).run(String(tgId));
  db.prepare(`INSERT INTO distributors (name, is_active) VALUES ('Test Dist', 1)`).run();
  const dist = db.prepare('SELECT id FROM distributors LIMIT 1').get() as { id: number };
  db.prepare(
    `INSERT INTO distributor_managers (distributor_id, tg_id, full_name, is_active) VALUES (?, ?, 'Иванов', 1)`,
  ).run(dist.id, String(tgId));
  db.prepare(
    `INSERT INTO distributor_applications (tg_id, full_name, distributor_id, status) VALUES (?, 'Иванов', ?, 'approved')`,
  ).run(String(tgId), dist.id);
  return { distributorId: dist.id };
}

// Minimal context mock collecting replies
function makeCtx(tgId: number, replies: string[] = []): any {
  return {
    from: { id: tgId },
    reply: async (text: string) => { replies.push(text); },
    answerCbQuery: async () => {},
  };
}

const BOT_MOCK: any = { telegram: { sendMessage: async () => {} } };
const TG_ID = 12345;

// ---------------------------------------------------------------------------
// 1. resolveDistributorId — fast path
// ---------------------------------------------------------------------------
describe('handleDistCatalog', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createDb();
    addProductDrafts.clear();
  });

  it('shows product list when manager is properly linked', async () => {
    seedApprovedManager(db, TG_ID);
    const replies: string[] = [];
    const ctx = makeCtx(TG_ID, replies);
    await handleDistCatalog(ctx, db);
    expect(replies.some((r) => r.includes('Ваши товары'))).toBe(true);
    expect(replies.every((r) => !r.includes('не привязан'))).toBe(true);
  });

  it('returns "not linked" when no distributor_managers row exists', async () => {
    db.prepare(`INSERT INTO users (tg_id, role) VALUES (?, 'distributor_manager')`).run(String(TG_ID));
    const replies: string[] = [];
    const ctx = makeCtx(TG_ID, replies);
    await handleDistCatalog(ctx, db);
    expect(replies.some((r) => r.includes('не привязан'))).toBe(true);
  });

  it('self-heals from approved distributor_application when manager row is missing', async () => {
    db.prepare(`INSERT INTO users (tg_id, role) VALUES (?, 'distributor_manager')`).run(String(TG_ID));
    db.prepare(`INSERT INTO distributors (name, is_active) VALUES ('Heal Dist', 1)`).run();
    const dist = db.prepare('SELECT id FROM distributors LIMIT 1').get() as { id: number };
    // application is approved and has distributor_id, but no distributor_managers row
    db.prepare(
      `INSERT INTO distributor_applications (tg_id, full_name, distributor_id, status) VALUES (?, 'Test', ?, 'approved')`,
    ).run(String(TG_ID), dist.id);

    const replies: string[] = [];
    const ctx = makeCtx(TG_ID, replies);
    await handleDistCatalog(ctx, db);

    // Should have healed and shown the catalog
    expect(replies.some((r) => r.includes('Ваши товары'))).toBe(true);

    // distributor_managers row should now exist
    const row = db
      .prepare('SELECT distributor_id, is_active FROM distributor_managers WHERE tg_id = ?')
      .get(String(TG_ID)) as { distributor_id: number; is_active: number } | undefined;
    expect(row).toBeDefined();
    expect(row!.distributor_id).toBe(dist.id);
    expect(row!.is_active).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 2. Add-product flow: inline category + subcategory creation
// ---------------------------------------------------------------------------
describe('add-product inline category creation', () => {
  let db: Database.Database;
  let distributorId: number;

  beforeEach(() => {
    db = createDb();
    addProductDrafts.clear();
    ({ distributorId } = seedApprovedManager(db, TG_ID));
  });

  async function runTextStep(text: string, replies: string[] = []): Promise<string[]> {
    const ctx = makeCtx(TG_ID, replies);
    await handleAddProductText(ctx, TG_ID, text, db);
    return replies;
  }

  async function runCallback(data: string, replies: string[] = []): Promise<string[]> {
    const ctx = makeCtx(TG_ID, replies);
    await handleDistCatalogCallback(ctx, data, db, BOT_MOCK);
    return replies;
  }

  it('prompts to create category when none exist (no categories in DB)', async () => {
    // Start FSM
    await runCallback('dist:cat:addproduct');
    await runTextStep('Coca-Cola 1L');     // ap_name
    await runTextStep('/skip');             // ap_description
    await runTextStep('50');               // ap_price
    const replies: string[] = [];
    await runTextStep('6', replies);        // ap_min_qty — no categories

    expect(replies.some((r) => r.includes('нет категорий'))).toBe(true);
    const draft = addProductDrafts.get(TG_ID)!;
    expect(draft.step).toBe('ap_new_cat');
  });

  it('creates category and subcategory inline, then asks for photos', async () => {
    await runCallback('dist:cat:addproduct');
    await runTextStep('Сок апельсиновый');  // ap_name
    await runTextStep('Натуральный');        // ap_description
    await runTextStep('80');                 // ap_price
    await runTextStep('12');                 // ap_min_qty → prompts new_cat

    // Create category
    const r1: string[] = [];
    await runTextStep('Напитки', r1);       // ap_new_cat
    expect(r1.some((r) => r.includes('подкатегори'))).toBe(true);

    // Create subcategory
    const r2: string[] = [];
    await runTextStep('Соки', r2);          // ap_new_sub
    expect(r2.some((r) => r.includes('фото') || r.includes('Фото'))).toBe(true);

    const draft = addProductDrafts.get(TG_ID)!;
    expect(draft.step).toBe('ap_photos');
    expect(draft.category_id).toBeGreaterThan(0);
    expect(draft.subcategory_id).toBeGreaterThan(0);

    // Category and subcategory should exist in DB
    const cat = db
      .prepare('SELECT name FROM categories WHERE distributor_id = ? LIMIT 1')
      .get(distributorId) as { name: string } | undefined;
    expect(cat?.name).toBe('Напитки');

    const sub = db
      .prepare('SELECT name FROM subcategories WHERE category_id = ? LIMIT 1')
      .get(draft.category_id) as { name: string } | undefined;
    expect(sub?.name).toBe('Соки');
  });

  it('/skip in ap_new_sub creates "Общее" subcategory', async () => {
    await runCallback('dist:cat:addproduct');
    await runTextStep('Продукт A');
    await runTextStep('/skip');
    await runTextStep('100');
    await runTextStep('1');           // → ap_new_cat
    await runTextStep('Прочее');      // → ap_new_sub

    const replies: string[] = [];
    await runTextStep('/skip', replies);  // → ap_photos
    expect(replies.some((r) => r.includes('фото') || r.includes('Фото'))).toBe(true);

    const draft = addProductDrafts.get(TG_ID)!;
    expect(draft.step).toBe('ap_photos');

    const sub = db
      .prepare('SELECT name FROM subcategories WHERE category_id = ? LIMIT 1')
      .get(draft.category_id) as { name: string } | undefined;
    expect(sub?.name).toBe('Общее');
  });

  it('shows category picker (with ➕ button) when categories already exist', async () => {
    // Pre-create a category
    db.prepare('INSERT INTO categories (distributor_id, name, is_active) VALUES (?, ?, 1)')
      .run(distributorId, 'Кондитерка');

    await runCallback('dist:cat:addproduct');
    await runTextStep('Торт Наполеон');
    await runTextStep('/skip');
    await runTextStep('350');
    const replies: string[] = [];
    await runTextStep('2', replies);  // ap_min_qty
    expect(replies.some((r) => r.includes('Кондитерка') || r.includes('категори'))).toBe(true);

    const draft = addProductDrafts.get(TG_ID)!;
    expect(draft.step).toBe('ap_category');
  });

  it('ap:cat:new callback triggers inline category creation', async () => {
    // Pre-create a category so normal picker is shown
    db.prepare('INSERT INTO categories (distributor_id, name, is_active) VALUES (?, ?, 1)')
      .run(distributorId, 'Напитки');

    await runCallback('dist:cat:addproduct');
    await runTextStep('Новый продукт');
    await runTextStep('/skip');
    await runTextStep('70');
    await runTextStep('5');  // shows category picker

    const r: string[] = [];
    await runCallback('ap:cat:new', r);
    expect(r.some((msg) => msg.includes('категори'))).toBe(true);
    expect(addProductDrafts.get(TG_ID)?.step).toBe('ap_new_cat');
  });
});

// ---------------------------------------------------------------------------
// 3. Full flow: new product with photos finalized correctly
// ---------------------------------------------------------------------------
describe('full add-product flow with photos', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createDb();
    addProductDrafts.clear();
    const { distributorId } = seedApprovedManager(db, TG_ID);
    db.prepare('INSERT INTO categories (distributor_id, name, is_active) VALUES (?, ?, 1)')
      .run(distributorId, 'Beverages');
    const catId = (db.prepare('SELECT id FROM categories LIMIT 1').get() as { id: number }).id;
    db.prepare('INSERT INTO subcategories (category_id, name, is_active) VALUES (?, ?, 1)')
      .run(catId, 'Juices');
  });

  it('product is saved with photos after full chat-style flow', async () => {
    const catId = (db.prepare('SELECT id FROM categories LIMIT 1').get() as { id: number }).id;
    const subId = (db.prepare('SELECT id FROM subcategories LIMIT 1').get() as { id: number }).id;

    // Step through the FSM
    const ctx = (replies: string[] = []) => makeCtx(TG_ID, replies);

    await handleDistCatalogCallback(ctx(), 'dist:cat:addproduct', db, BOT_MOCK);
    await handleAddProductText(ctx(), TG_ID, 'Orange Juice 1L', db);
    await handleAddProductText(ctx(), TG_ID, 'Fresh squeezed', db);
    await handleAddProductText(ctx(), TG_ID, '95.50', db);
    await handleAddProductText(ctx(), TG_ID, '6', db);  // → shows category picker

    // Select category
    await handleDistCatalogCallback(ctx(), `ap:cat:${catId}`, db, BOT_MOCK);
    // Select subcategory
    await handleDistCatalogCallback(ctx(), `ap:sub:${subId}`, db, BOT_MOCK);

    // Draft should be at ap_photos now
    expect(addProductDrafts.get(TG_ID)?.step).toBe('ap_photos');

    // Send a photo
    const photoCtx = {
      from: { id: TG_ID },
      reply: async (text: string) => {},
      answerCbQuery: async () => {},
      message: { photo: [{ file_id: 'file_abc' }, { file_id: 'file_abc_large' }] },
    };
    await handleAddProductPhoto(photoCtx as any, db, BOT_MOCK);

    // Draft should remember the photo
    const draftAfterPhoto = addProductDrafts.get(TG_ID);
    expect(draftAfterPhoto?.photo_file_ids).toHaveLength(1);
    expect(draftAfterPhoto?.photo_file_ids?.[0]).toBe('file_abc_large');

    // Finish
    const finalReplies: string[] = [];
    await handleDistCatalogCallback(makeCtx(TG_ID, finalReplies), 'ap:done_photos', db, BOT_MOCK);

    // Product should be in DB
    const products = db.prepare('SELECT * FROM products').all() as { name: string; unit_price: number }[];
    expect(products).toHaveLength(1);
    expect(products[0].name).toBe('Orange Juice 1L');
    expect(products[0].unit_price).toBeCloseTo(95.5);

    // Photo should be linked
    const imgs = db.prepare('SELECT file_id FROM product_images').all() as { file_id: string }[];
    expect(imgs).toHaveLength(1);
    expect(imgs[0].file_id).toBe('file_abc_large');

    // FSM cleaned up
    expect(addProductDrafts.has(TG_ID)).toBe(false);

    // Success reply sent
    expect(finalReplies.some((r) => r.includes('добавлен'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 4. Admin approval upsert — existing inactive row gets reactivated
// ---------------------------------------------------------------------------
describe('admin approval upsert', () => {
  it('reactivates an existing is_active=0 manager row on approval', () => {
    const db = createDb();
    db.prepare(`INSERT INTO distributors (name, is_active) VALUES ('Corp', 1)`).run();
    const dist = db.prepare('SELECT id FROM distributors LIMIT 1').get() as { id: number };
    db.prepare(
      `INSERT INTO distributor_applications (tg_id, full_name, distributor_id, status) VALUES ('9999', 'Bob', ?, 'pending')`,
    ).run(dist.id);
    // Pre-existing inactive row
    db.prepare(
      `INSERT INTO distributor_managers (distributor_id, tg_id, full_name, is_active) VALUES (?, '9999', 'Bob', 0)`,
    ).run(dist.id);

    // Simulate the fixed approval logic
    db.prepare("UPDATE distributor_applications SET status = 'approved' WHERE tg_id = ?").run('9999');
    const app = db
      .prepare('SELECT full_name, phone, distributor_id FROM distributor_applications WHERE tg_id = ?')
      .get('9999') as { full_name: string | null; phone: string | null; distributor_id: number | null };

    expect(app?.distributor_id).toBe(dist.id);

    db.prepare("UPDATE distributors SET is_active = 1 WHERE id = ?").run(app.distributor_id);

    const existing = db
      .prepare('SELECT id FROM distributor_managers WHERE tg_id = ?')
      .get('9999');

    if (existing) {
      db.prepare(
        'UPDATE distributor_managers SET distributor_id = ?, full_name = ?, phone = ?, is_active = 1 WHERE tg_id = ?',
      ).run(app.distributor_id, app.full_name ?? null, app.phone ?? null, '9999');
    } else {
      db.prepare(
        `INSERT INTO distributor_managers (distributor_id, tg_id, full_name, phone, is_active) VALUES (?, ?, ?, ?, 1)`,
      ).run(app.distributor_id, '9999', app.full_name ?? null, app.phone ?? null);
    }

    const mgr = db
      .prepare('SELECT is_active, distributor_id FROM distributor_managers WHERE tg_id = ?')
      .get('9999') as { is_active: number; distributor_id: number };
    expect(mgr.is_active).toBe(1);
    expect(mgr.distributor_id).toBe(dist.id);

    // Should be exactly one row (no duplicate)
    const count = (
      db.prepare('SELECT COUNT(*) as cnt FROM distributor_managers WHERE tg_id = ?').get('9999') as {
        cnt: number;
      }
    ).cnt;
    expect(count).toBe(1);

    db.close();
  });
});
