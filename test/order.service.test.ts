import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { OrdersService } from '../src/services/orders.service';
import { CartRepository } from '../src/db/repositories/cart.repository';
import { StoreProfilesRepository } from '../src/db/repositories/store-profiles.repository';
import { UsersRepository } from '../src/db/repositories/users.repository';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const R4_SCHEMA = `
CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id      TEXT    NOT NULL UNIQUE,
  username   TEXT,
  role       TEXT    CHECK (role IN ('shop_owner', 'distributor_manager', 'admin')),
  full_name  TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE store_profiles (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id                  INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  contact_full_name        TEXT,
  phone_primary            TEXT,
  phone_secondary          TEXT,
  store_name               TEXT,
  store_type               TEXT,
  city                     TEXT,
  delivery_comment         TEXT,
  preferred_delivery_time  TEXT,
  registration_complete    INTEGER NOT NULL DEFAULT 0,
  approval_status          TEXT    NOT NULL DEFAULT 'pending',
  created_at               TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at               TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE store_addresses (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  store_profile_id  INTEGER NOT NULL REFERENCES store_profiles(id) ON DELETE CASCADE,
  address           TEXT    NOT NULL,
  is_default        INTEGER NOT NULL DEFAULT 0,
  comment           TEXT
);
CREATE TABLE categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE subcategories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE products (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id    INTEGER NOT NULL REFERENCES categories(id),
  subcategory_id INTEGER NOT NULL REFERENCES subcategories(id),
  name           TEXT    NOT NULL,
  sku            TEXT,
  unit_price     REAL    NOT NULL DEFAULT 0,
  min_order_qty  INTEGER NOT NULL DEFAULT 1,
  stock_status   TEXT    NOT NULL DEFAULT 'in_stock',
  image_url      TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE cart_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty         INTEGER NOT NULL CHECK (qty > 0),
  added_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, product_id)
);
CREATE TABLE orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number     TEXT    NOT NULL UNIQUE,
  store_profile_id INTEGER NOT NULL REFERENCES store_profiles(id),
  address_id       INTEGER REFERENCES store_addresses(id),
  status           TEXT    NOT NULL DEFAULT 'new',
  total_amount     REAL    NOT NULL DEFAULT 0,
  customer_comment TEXT,
  cancel_deadline  TEXT,
  created_at       TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE order_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  qty         INTEGER NOT NULL CHECK (qty > 0),
  unit_price  REAL    NOT NULL CHECK (unit_price >= 0),
  total_price REAL    NOT NULL CHECK (total_price >= 0)
);
`;

function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(R4_SCHEMA);
  return db;
}

type SeedResult = {
  userId: number;
  storeProfileId: number;
  productId: number;
  productPrice: number;
  categoryId: number;
  subcategoryId: number;
};

function seedDb(db: Database.Database): SeedResult {
  db.prepare(`INSERT INTO users (tg_id, full_name, role) VALUES ('100001', 'Test User', 'shop_owner')`).run();
  const userId = (db.prepare('SELECT id FROM users WHERE tg_id = ?').get('100001') as { id: number }).id;

  db.prepare(`INSERT INTO store_profiles (user_id, store_name) VALUES (?, 'My Store')`).run(userId);
  const storeProfileId = (
    db.prepare('SELECT id FROM store_profiles WHERE user_id = ?').get(userId) as { id: number }
  ).id;

  db.prepare(`INSERT INTO categories (name) VALUES ('Food')`).run();
  const categoryId = (db.prepare('SELECT id FROM categories LIMIT 1').get() as { id: number }).id;

  db.prepare(`INSERT INTO subcategories (category_id, name) VALUES (?, 'Drinks')`).run(categoryId);
  const subcategoryId = (
    db.prepare('SELECT id FROM subcategories WHERE category_id = ? LIMIT 1').get(categoryId) as { id: number }
  ).id;

  const productPrice = 150;
  db.prepare(
    `INSERT INTO products (category_id, subcategory_id, name, unit_price) VALUES (?, ?, 'Widget', ?)`,
  ).run(categoryId, subcategoryId, productPrice);
  const productId = (db.prepare('SELECT id FROM products LIMIT 1').get() as { id: number }).id;

  return { userId, storeProfileId, productId, productPrice, categoryId, subcategoryId };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('OrdersService.createOrder', () => {
  let db: Database.Database;
  let storeProfileId: number;
  let productId: number;
  let productPrice: number;
  let categoryId: number;
  let subcategoryId: number;

  beforeEach(() => {
    db = createTestDb();
    ({ storeProfileId, productId, productPrice, categoryId, subcategoryId } = seedDb(db));
  });

  it('calculates totalAmount correctly for a single item', () => {
    const qty = 3;
    const service = new OrdersService(db);

    const result = service.createOrder(
      storeProfileId,
      null,
      [{ product_id: productId, qty, unit_price: productPrice }],
      null,
    );

    expect(result.totalAmount).toBe(qty * productPrice);
  });

  it('calculates totalAmount correctly for multiple items', () => {
    const price2 = 200;
    db.prepare(
      `INSERT INTO products (category_id, subcategory_id, name, unit_price) VALUES (?, ?, 'Gadget', ?)`,
    ).run(categoryId, subcategoryId, price2);
    const productId2 = (
      db.prepare('SELECT id FROM products WHERE name = ? LIMIT 1').get('Gadget') as { id: number }
    ).id;

    const qty1 = 2;
    const qty2 = 1;
    const service = new OrdersService(db);

    const result = service.createOrder(
      storeProfileId,
      null,
      [
        { product_id: productId, qty: qty1, unit_price: productPrice },
        { product_id: productId2, qty: qty2, unit_price: price2 },
      ],
      null,
    );

    expect(result.totalAmount).toBe(qty1 * productPrice + qty2 * price2);
  });

  it('generates a properly formatted order_number', () => {
    const service = new OrdersService(db);
    const result = service.createOrder(
      storeProfileId,
      null,
      [{ product_id: productId, qty: 1, unit_price: productPrice }],
      null,
    );
    expect(result.orderNumber).toMatch(/^ORD-\d{8}-\d{4}$/);
  });

  it('throws when items array is empty', () => {
    const service = new OrdersService(db);
    expect(() => service.createOrder(storeProfileId, null, [], null)).toThrow(/item/i);
  });

  it('stores order row in DB with status new and cancel_deadline set', () => {
    const service = new OrdersService(db);
    const result = service.createOrder(
      storeProfileId,
      null,
      [{ product_id: productId, qty: 2, unit_price: productPrice }],
      'Please deliver quickly',
    );

    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(result.orderId) as Record<string, unknown>;
    expect(row).not.toBeNull();
    expect(row['status']).toBe('new');
    expect(row['customer_comment']).toBe('Please deliver quickly');
    expect(row['total_amount']).toBe(2 * productPrice);
    expect(typeof row['cancel_deadline']).toBe('string');
  });

  it('rolls back when a bad product_id is provided', () => {
    const service = new OrdersService(db);

    db.prepare(
      `INSERT INTO products (category_id, subcategory_id, name, unit_price) VALUES (?, ?, 'Extra', 50)`,
    ).run(categoryId, subcategoryId);
    const goodId2 = (db.prepare('SELECT id FROM products WHERE name = ? LIMIT 1').get('Extra') as { id: number }).id;

    const countBefore = (db.prepare('SELECT COUNT(*) AS c FROM orders').get() as { c: number }).c;

    expect(() =>
      service.createOrder(
        storeProfileId,
        null,
        [
          { product_id: goodId2, qty: 1, unit_price: 50 },
          { product_id: 99999, qty: 1, unit_price: 10 }, // FK violation
        ],
        null,
      ),
    ).toThrow();

    const countAfter = (db.prepare('SELECT COUNT(*) AS c FROM orders').get() as { c: number }).c;
    expect(countAfter).toBe(countBefore);
  });
});

// ---------------------------------------------------------------------------

describe('CartRepository', () => {
  let db: Database.Database;
  let userId: number;
  let productId: number;
  let productPrice: number;

  beforeEach(() => {
    db = createTestDb();
    ({ userId, productId, productPrice } = seedDb(db));
  });

  it('adds an item and retrieves it', () => {
    const repo = new CartRepository(db);
    repo.addItem(userId, productId, 2);
    const items = repo.getItems(userId);
    expect(items).toHaveLength(1);
    expect(items[0].product_id).toBe(productId);
    expect(items[0].qty).toBe(2);
  });

  it('upserts qty when the same product is added again', () => {
    const repo = new CartRepository(db);
    repo.addItem(userId, productId, 3);
    repo.addItem(userId, productId, 2);
    const items = repo.getItems(userId);
    expect(items[0].qty).toBe(5);
  });

  it('removes an item from the cart', () => {
    const repo = new CartRepository(db);
    repo.addItem(userId, productId, 1);
    repo.removeItem(userId, productId);
    expect(repo.getItems(userId)).toHaveLength(0);
  });

  it('clears all items for a user', () => {
    const repo = new CartRepository(db);
    repo.addItem(userId, productId, 1);
    repo.clearCart(userId);
    expect(repo.getItems(userId)).toHaveLength(0);
  });

  it('calculates getTotal correctly', () => {
    const repo = new CartRepository(db);
    repo.addItem(userId, productId, 3);
    expect(repo.getTotal(userId)).toBe(3 * productPrice);
  });

  it('returns 0 total for empty cart', () => {
    const repo = new CartRepository(db);
    expect(repo.getTotal(userId)).toBe(0);
  });
});

// ---------------------------------------------------------------------------

describe('StoreProfilesRepository', () => {
  let db: Database.Database;
  let userId: number;

  beforeEach(() => {
    db = createTestDb();
    ({ userId } = seedDb(db));
  });

  it('findByUserId returns profile after upsert', () => {
    const repo = new StoreProfilesRepository(db);
    const profile = repo.upsert({ user_id: userId, store_name: 'Shop A', phone_primary: '+996500001' });
    expect(profile.store_name).toBe('Shop A');
    expect(profile.phone_primary).toBe('+996500001');
  });

  it('upsert is idempotent — second call merges with COALESCE', () => {
    const repo = new StoreProfilesRepository(db);
    repo.upsert({ user_id: userId, store_name: 'Initial' });
    const updated = repo.upsert({ user_id: userId, phone_primary: '+996500002' });
    // store_name preserved from first upsert; phone added
    expect(updated.store_name).toBe('Initial');
    expect(updated.phone_primary).toBe('+996500002');
  });

  it('findById returns the same profile', () => {
    const repo = new StoreProfilesRepository(db);
    const profile = repo.upsert({ user_id: userId });
    const found = repo.findById(profile.id);
    expect(found?.id).toBe(profile.id);
  });

  it('returns null for non-existent userId', () => {
    const repo = new StoreProfilesRepository(db);
    expect(repo.findByUserId(9999)).toBeNull();
  });

  it('setComplete marks registration_complete = 1', () => {
    const repo = new StoreProfilesRepository(db);
    const profile = repo.upsert({ user_id: userId });
    expect(profile.registration_complete).toBe(0);
    repo.setComplete(profile.id);
    const updated = repo.findById(profile.id);
    expect(updated?.registration_complete).toBe(1);
  });
});

// ---------------------------------------------------------------------------

describe('UsersRepository', () => {
  it('findById returns null for non-existent id', () => {
    const db = createTestDb();
    const repo = new UsersRepository(db);
    expect(repo.findById(999)).toBeNull();
  });

  it('returns the user after creation', () => {
    const db = createTestDb();
    db.prepare(`INSERT INTO users (tg_id, full_name) VALUES ('200001', 'Alice')`).run();
    const repo = new UsersRepository(db);
    const user = repo.findByTgId('200001');
    expect(user).not.toBeNull();
    const byId = repo.findById(user!.id);
    expect(byId?.full_name).toBe('Alice');
  });
});

// ---------------------------------------------------------------------------

describe('canCancel logic', () => {
  function canCancel(cancelDeadline: string | null, status: string): boolean {
    const now = new Date();
    const deadline = cancelDeadline ? new Date(cancelDeadline) : null;
    return (
      deadline !== null &&
      now < deadline &&
      (status === 'new' || status === 'accepted')
    );
  }

  it('returns true when deadline is in the future and status is new', () => {
    const future = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    expect(canCancel(future, 'new')).toBe(true);
  });

  it('returns true when deadline is in the future and status is accepted', () => {
    const future = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    expect(canCancel(future, 'accepted')).toBe(true);
  });

  it('returns false when deadline is in the past', () => {
    const past = new Date(Date.now() - 60 * 1000).toISOString();
    expect(canCancel(past, 'new')).toBe(false);
  });

  it('returns false when cancel_deadline is null', () => {
    expect(canCancel(null, 'new')).toBe(false);
  });

  it('returns false when status is cancelled', () => {
    const future = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    expect(canCancel(future, 'cancelled')).toBe(false);
  });

  it('returns false when status is completed', () => {
    const future = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    expect(canCancel(future, 'completed')).toBe(false);
  });

  it('OrdersService sets cancel_deadline ~15 min in the future', () => {
    const db = createTestDb();
    const { storeProfileId, productId, productPrice } = seedDb(db);
    const service = new OrdersService(db);
    const before = Date.now();
    const result = service.createOrder(
      storeProfileId,
      null,
      [{ product_id: productId, qty: 1, unit_price: productPrice }],
      null,
    );
    const after = Date.now();
    const row = db.prepare('SELECT cancel_deadline FROM orders WHERE id = ?').get(result.orderId) as { cancel_deadline: string };
    const deadlineMs = new Date(row.cancel_deadline).getTime();
    expect(deadlineMs).toBeGreaterThanOrEqual(before + 15 * 60 * 1000 - 1000);
    expect(deadlineMs).toBeLessThanOrEqual(after + 15 * 60 * 1000 + 1000);
  });
});
