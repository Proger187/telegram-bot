import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { buildDistributorExcel } from '../src/services/excel-export.service';

// ---------------------------------------------------------------------------
// Minimal schema needed for the export query
// ---------------------------------------------------------------------------
const SCHEMA = `
CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id      TEXT NOT NULL UNIQUE,
  role       TEXT
);
CREATE TABLE store_profiles (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id                 INTEGER NOT NULL REFERENCES users(id),
  store_name              TEXT,
  contact_full_name       TEXT,
  phone_primary           TEXT,
  preferred_delivery_time TEXT
);
CREATE TABLE store_addresses (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  store_profile_id INTEGER NOT NULL REFERENCES store_profiles(id),
  address          TEXT    NOT NULL,
  is_default       INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE distributors (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT NOT NULL,
  commission_percent REAL NOT NULL DEFAULT 5.0,
  is_active          INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE categories (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id INTEGER NOT NULL,
  name           TEXT NOT NULL,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  is_active      INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE subcategories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE products (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id INTEGER NOT NULL,
  category_id    INTEGER NOT NULL,
  subcategory_id INTEGER NOT NULL,
  name           TEXT NOT NULL,
  unit_price     REAL NOT NULL DEFAULT 0,
  min_order_qty  INTEGER NOT NULL DEFAULT 1,
  stock_status   TEXT NOT NULL DEFAULT 'in_stock',
  is_active      INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE orders (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number        TEXT NOT NULL UNIQUE,
  store_profile_id    INTEGER NOT NULL REFERENCES store_profiles(id),
  distributor_id      INTEGER NOT NULL REFERENCES distributors(id),
  delivery_address_id INTEGER REFERENCES store_addresses(id),
  status              TEXT NOT NULL DEFAULT 'new',
  total_amount        REAL NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE order_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER NOT NULL REFERENCES orders(id),
  product_id  INTEGER NOT NULL REFERENCES products(id),
  qty         INTEGER NOT NULL,
  unit_price  REAL    NOT NULL,
  total_price REAL    NOT NULL
);
`;

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

function seedOrders(db: Database.Database, distId: number, month: string): void {
  // User + profile
  db.prepare(`INSERT INTO users (tg_id, role) VALUES ('111', 'shop_owner')`).run();
  const userId = (db.prepare('SELECT id FROM users WHERE tg_id = ?').get('111') as { id: number }).id;
  db.prepare(
    `INSERT INTO store_profiles (user_id, store_name, contact_full_name, phone_primary, preferred_delivery_time)
     VALUES (?, 'Магазин Тест', 'Иван Иванов', '+996700000001', 'Утро')`,
  ).run(userId);
  const profileId = (db.prepare('SELECT id FROM store_profiles WHERE user_id = ?').get(userId) as { id: number }).id;

  // Category / subcategory / product
  db.prepare(`INSERT INTO categories (distributor_id, name) VALUES (?, 'Food')`).run(distId);
  const catId = (db.prepare('SELECT id FROM categories WHERE distributor_id = ?').get(distId) as { id: number }).id;
  db.prepare(`INSERT INTO subcategories (category_id, name) VALUES (?, 'Drinks')`).run(catId);
  const subId = (db.prepare('SELECT id FROM subcategories WHERE category_id = ?').get(catId) as { id: number }).id;
  db.prepare(`INSERT INTO products (distributor_id, category_id, subcategory_id, name, unit_price) VALUES (?, ?, ?, 'Cola', 50)`).run(distId, catId, subId);
  const prodId = (db.prepare('SELECT id FROM products WHERE distributor_id = ?').get(distId) as { id: number }).id;

  // Two orders in the given month
  for (let i = 1; i <= 2; i++) {
    const orderNum = `ORD-TEST-000${i}`;
    const createdAt = `${month}-0${i} 10:00:00`;
    db.prepare(
      `INSERT INTO orders (order_number, store_profile_id, distributor_id, status, total_amount, created_at)
       VALUES (?, ?, ?, 'transmitted', ?, ?)`,
    ).run(orderNum, profileId, distId, 500 * i, createdAt);
    const orderId = (db.prepare('SELECT id FROM orders WHERE order_number = ?').get(orderNum) as { id: number }).id;
    db.prepare(
      `INSERT INTO order_items (order_id, product_id, qty, unit_price, total_price) VALUES (?, ?, ?, ?, ?)`,
    ).run(orderId, prodId, i * 2, 50, 100 * i);
  }
}

describe('buildDistributorExcel', () => {
  it('returns a non-empty Buffer for a distributor with 2 orders', async () => {
    const db = createTestDb();
    db.prepare(`INSERT INTO distributors (name, commission_percent, is_active) VALUES ('Dist A', 5.0, 1)`).run();
    const distId = (db.prepare('SELECT id FROM distributors LIMIT 1').get() as { id: number }).id;

    seedOrders(db, distId, '2026-03');

    const buffer = await buildDistributorExcel(db, distId, '2026-03');
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('returns a non-empty Buffer even when no orders exist (totals-only file)', async () => {
    const db = createTestDb();
    db.prepare(`INSERT INTO distributors (name, commission_percent, is_active) VALUES ('Dist B', 5.0, 1)`).run();
    const distId = (db.prepare('SELECT id FROM distributors LIMIT 1').get() as { id: number }).id;

    const buffer = await buildDistributorExcel(db, distId, '2026-03');
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(0);
  });
});
