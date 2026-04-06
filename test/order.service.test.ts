import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { OrdersService, CreateOrderV2Input } from '../src/services/orders.service';
import { UsersRepository } from '../src/db/repositories/users.repository';
import { CartRepository } from '../src/db/repositories/cart.repository';
import { StoreProfilesRepository } from '../src/db/repositories/store-profiles.repository';
import { DistributorsRepository } from '../src/db/repositories/distributors.repository';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const V2_SCHEMA = `
CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id      TEXT    NOT NULL UNIQUE,
  username   TEXT,
  role       TEXT    CHECK (role IN ('shop_owner', 'distributor_manager', 'admin')),
  full_name  TEXT,
  created_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE store_profiles (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id                  INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  contact_full_name        TEXT,
  phone_primary            TEXT,
  phone_secondary          TEXT,
  store_name               TEXT,
  legal_name               TEXT,
  tax_id                   TEXT,
  store_type               TEXT,
  city                     TEXT,
  delivery_comment         TEXT,
  preferred_delivery_time  TEXT,
  payment_type             TEXT,
  location_lat             REAL,
  location_lng             REAL,
  registration_complete    INTEGER NOT NULL DEFAULT 0 CHECK (registration_complete IN (0, 1)),
  approval_status          TEXT    NOT NULL DEFAULT 'approved'
                             CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  created_at               TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at               TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE store_addresses (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  store_profile_id  INTEGER NOT NULL REFERENCES store_profiles(id) ON DELETE CASCADE,
  address           TEXT    NOT NULL,
  is_default        INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  comment           TEXT
);
CREATE TABLE distributors (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT    NOT NULL,
  description        TEXT,
  commission_percent REAL    NOT NULL DEFAULT 5.0 CHECK (commission_percent >= 0),
  is_active          INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  admin_chat_id      TEXT,
  created_at         TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE categories (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id  INTEGER NOT NULL REFERENCES distributors(id) ON DELETE CASCADE,
  name            TEXT    NOT NULL,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);
CREATE TABLE subcategories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);
CREATE TABLE brands (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  subcategory_id   INTEGER NOT NULL REFERENCES subcategories(id) ON DELETE CASCADE,
  name             TEXT    NOT NULL,
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);
CREATE TABLE products (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id    INTEGER NOT NULL REFERENCES distributors(id) ON DELETE CASCADE,
  category_id       INTEGER NOT NULL REFERENCES categories(id),
  subcategory_id    INTEGER NOT NULL REFERENCES subcategories(id),
  brand_id          INTEGER REFERENCES brands(id),
  name              TEXT    NOT NULL,
  sku               TEXT,
  unit_price        REAL    NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  min_order_qty     INTEGER NOT NULL DEFAULT 1 CHECK (min_order_qty > 0),
  stock_status      TEXT    NOT NULL DEFAULT 'in_stock'
                      CHECK (stock_status IN ('in_stock', 'on_order', 'out_of_stock')),
  is_active         INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at        TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE cart_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty         INTEGER NOT NULL CHECK (qty > 0),
  added_at    TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, product_id)
);
CREATE TABLE orders (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number         TEXT    NOT NULL UNIQUE,
  store_profile_id     INTEGER NOT NULL REFERENCES store_profiles(id),
  distributor_id       INTEGER NOT NULL REFERENCES distributors(id),
  delivery_address_id  INTEGER REFERENCES store_addresses(id),
  status               TEXT    NOT NULL DEFAULT 'new'
                         CHECK (status IN ('new','transmitted','accepted','rejected','in_delivery','completed','cancelled')),
  total_amount         REAL    NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  customer_comment     TEXT,
  source_channel       TEXT    NOT NULL DEFAULT 'telegram_bot',
  mediation_confirmed  INTEGER NOT NULL DEFAULT 0 CHECK (mediation_confirmed IN (0, 1)),
  billing_month        TEXT,
  created_at           TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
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
  db.exec(V2_SCHEMA);
  return db;
}

type SeedResult = {
  userId: number;
  storeProfileId: number;
  distributorId: number;
  productId: number;
  productPrice: number;
};

function seedDb(db: Database.Database): SeedResult {
  // Insert user
  db.prepare(`INSERT INTO users (tg_id, full_name, role) VALUES ('100001', 'Test User', 'shop_owner')`).run();
  const userId = (db.prepare('SELECT id FROM users WHERE tg_id = ?').get('100001') as { id: number }).id;

  // Insert store_profile
  db.prepare(`INSERT INTO store_profiles (user_id, store_name) VALUES (?, 'My Store')`).run(userId);
  const storeProfileId = (
    db.prepare('SELECT id FROM store_profiles WHERE user_id = ?').get(userId) as { id: number }
  ).id;

  // Insert distributor
  db.prepare(`INSERT INTO distributors (name, commission_percent) VALUES ('Dist Co', 5.0)`).run();
  const distributorId = (
    db.prepare('SELECT id FROM distributors ORDER BY id DESC LIMIT 1').get() as { id: number }
  ).id;

  // Insert category -> subcategory -> product hierarchy
  db.prepare(`INSERT INTO categories (distributor_id, name) VALUES (?, 'Food')`).run(distributorId);
  const categoryId = (
    db.prepare('SELECT id FROM categories WHERE distributor_id = ?').get(distributorId) as { id: number }
  ).id;

  db.prepare(`INSERT INTO subcategories (category_id, name) VALUES (?, 'Drinks')`).run(categoryId);
  const subcategoryId = (
    db.prepare('SELECT id FROM subcategories WHERE category_id = ?').get(categoryId) as { id: number }
  ).id;

  const productPrice = 150;
  db.prepare(
    `INSERT INTO products (distributor_id, category_id, subcategory_id, name, unit_price) VALUES (?, ?, ?, 'Widget', ?)`,
  ).run(distributorId, categoryId, subcategoryId, productPrice);
  const productId = (
    db.prepare('SELECT id FROM products WHERE distributor_id = ? LIMIT 1').get(distributorId) as { id: number }
  ).id;

  return { userId, storeProfileId, distributorId, productId, productPrice };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('OrdersService.createOrder', () => {
  let db: Database.Database;
  let storeProfileId: number;
  let distributorId: number;
  let productId: number;
  let productPrice: number;

  beforeEach(() => {
    db = createTestDb();
    ({ storeProfileId, distributorId, productId, productPrice } = seedDb(db));
  });

  it('calculates totalAmount correctly for a single item', () => {
    const qty = 3;
    const service = new OrdersService(db);

    const result = service.createOrder({
      storeProfileId,
      distributorId,
      deliveryAddressId: null,
      customerComment: null,
      items: [{ productId, qty, unitPrice: productPrice }],
    });

    expect(result.totalAmount).toBe(qty * productPrice);
  });

  it('calculates totalAmount correctly for multiple items', () => {
    const { categoryId, subcategoryId } = (() => {
      const catRow = db.prepare('SELECT id FROM categories WHERE distributor_id = ? LIMIT 1').get(distributorId) as { id: number };
      const subRow = db.prepare('SELECT id FROM subcategories WHERE category_id = ? LIMIT 1').get(catRow.id) as { id: number };
      return { categoryId: catRow.id, subcategoryId: subRow.id };
    })();

    const price2 = 200;
    db.prepare(
      `INSERT INTO products (distributor_id, category_id, subcategory_id, name, unit_price) VALUES (?, ?, ?, 'Gadget', ?)`,
    ).run(distributorId, categoryId, subcategoryId, price2);
    const productId2 = (
      db.prepare('SELECT id FROM products WHERE name = ? LIMIT 1').get('Gadget') as { id: number }
    ).id;

    const qty1 = 2;
    const qty2 = 1;
    const service = new OrdersService(db);

    const result = service.createOrder({
      storeProfileId,
      distributorId,
      deliveryAddressId: null,
      customerComment: null,
      items: [
        { productId, qty: qty1, unitPrice: productPrice },
        { productId: productId2, qty: qty2, unitPrice: price2 },
      ],
    });

    expect(result.totalAmount).toBe(qty1 * productPrice + qty2 * price2);
  });

  it('generates a properly formatted order_number', () => {
    const service = new OrdersService(db);
    const result = service.createOrder({
      storeProfileId,
      distributorId,
      deliveryAddressId: null,
      customerComment: null,
      items: [{ productId, qty: 1, unitPrice: productPrice }],
    });
    expect(result.orderNumber).toMatch(/^ORD-\d{8}-\d{4}$/);
  });

  it('throws when items array is empty', () => {
    const service = new OrdersService(db);
    const input: CreateOrderV2Input = {
      storeProfileId,
      distributorId,
      deliveryAddressId: null,
      customerComment: null,
      items: [],
    };
    expect(() => service.createOrder(input)).toThrow(/item/i);
  });

  it('stores order row in DB with status transmitted', () => {
    const service = new OrdersService(db);
    const result = service.createOrder({
      storeProfileId,
      distributorId,
      deliveryAddressId: null,
      customerComment: 'Please deliver quickly',
      items: [{ productId, qty: 2, unitPrice: productPrice }],
    });

    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(result.orderId) as Record<string, unknown>;
    expect(row).not.toBeNull();
    expect(row['status']).toBe('transmitted');
    expect(row['customer_comment']).toBe('Please deliver quickly');
    expect(row['total_amount']).toBe(2 * productPrice);
  });

  it('rolls back when a bad product_id is provided', () => {
    const service = new OrdersService(db);

    const { categoryId, subcategoryId } = (() => {
      const catRow = db.prepare('SELECT id FROM categories WHERE distributor_id = ? LIMIT 1').get(distributorId) as { id: number };
      const subRow = db.prepare('SELECT id FROM subcategories WHERE category_id = ? LIMIT 1').get(catRow.id) as { id: number };
      return { categoryId: catRow.id, subcategoryId: subRow.id };
    })();

    // Insert a valid product first so first item succeeds
    db.prepare(
      `INSERT INTO products (distributor_id, category_id, subcategory_id, name, unit_price) VALUES (?, ?, ?, 'Extra', 50)`,
    ).run(distributorId, categoryId, subcategoryId);
    const goodId2 = (db.prepare('SELECT id FROM products WHERE name = ? LIMIT 1').get('Extra') as { id: number }).id;

    const countBefore = (db.prepare('SELECT COUNT(*) AS c FROM orders').get() as { c: number }).c;

    expect(() =>
      service.createOrder({
        storeProfileId,
        distributorId,
        deliveryAddressId: null,
        customerComment: null,
        items: [
          { productId: goodId2, qty: 1, unitPrice: 50 },
          { productId: 99999, qty: 1, unitPrice: 10 }, // FK violation
        ],
      }),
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

describe('DistributorsRepository', () => {
  let db: Database.Database;
  let distributorId: number;

  beforeEach(() => {
    db = createTestDb();
    ({ distributorId } = seedDb(db));
  });

  it('findById returns the seeded distributor', () => {
    const repo = new DistributorsRepository(db);
    const dist = repo.findById(distributorId);
    expect(dist).not.toBeNull();
    expect(dist?.name).toBe('Dist Co');
  });

  it('listActive returns only active distributors', () => {
    const repo = new DistributorsRepository(db);
    db.prepare(`INSERT INTO distributors (name, is_active) VALUES ('Inactive Co', 0)`).run();
    const active = repo.listActive();
    expect(active.every((d) => d.is_active === 1)).toBe(true);
    expect(active.some((d) => d.name === 'Dist Co')).toBe(true);
    expect(active.every((d) => d.name !== 'Inactive Co')).toBe(true);
  });

  it('findById returns null for non-existent id', () => {
    const repo = new DistributorsRepository(db);
    expect(repo.findById(9999)).toBeNull();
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
