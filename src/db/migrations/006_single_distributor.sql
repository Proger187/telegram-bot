-- Migration 006: Redesign for single-distributor model.
-- Drops all v2 multi-distributor tables and creates a flat 11-table schema.
-- No BEGIN/COMMIT — runner wraps in db.transaction().

-- ============================================================
-- 1. Drop all v2 tables in reverse FK order
-- ============================================================
DROP TABLE IF EXISTS billing_reports;
DROP TABLE IF EXISTS notifications_log;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS cart_items;
DROP TABLE IF EXISTS favorites;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS brands;
DROP TABLE IF EXISTS subcategories;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS distributor_managers;
DROP TABLE IF EXISTS distributors;
DROP TABLE IF EXISTS store_addresses;
DROP TABLE IF EXISTS store_profiles;
DROP TABLE IF EXISTS users;

-- ============================================================
-- 2. Fresh schema
-- ============================================================

CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id      TEXT    NOT NULL UNIQUE,
  username   TEXT,
  role       TEXT    CHECK (role IN ('shop_owner', 'manager', 'admin')),
  full_name  TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Managers who receive order notifications.
-- Populated when a user picks "Я менеджер" on first /start.
-- Admin must set status='approved' before the manager receives anything.
CREATE TABLE managers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id      TEXT    NOT NULL UNIQUE,
  full_name  TEXT,
  phone      TEXT,
  status     TEXT    NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE store_profiles (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id                 INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  contact_full_name       TEXT,
  phone_primary           TEXT,
  phone_secondary         TEXT,
  store_name              TEXT,
  store_type              TEXT,
  city                    TEXT,
  delivery_comment        TEXT,
  preferred_delivery_time TEXT,
  registration_complete   INTEGER NOT NULL DEFAULT 0 CHECK (registration_complete IN (0,1)),
  approval_status         TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (approval_status IN ('pending','approved','rejected')),
  created_at              TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at              TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE store_addresses (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  store_profile_id INTEGER NOT NULL REFERENCES store_profiles(id) ON DELETE CASCADE,
  address          TEXT    NOT NULL,
  is_default       INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  comment          TEXT
);

CREATE TABLE categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);

CREATE TABLE subcategories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);

CREATE TABLE products (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id      INTEGER NOT NULL REFERENCES categories(id),
  subcategory_id   INTEGER NOT NULL REFERENCES subcategories(id),
  name             TEXT    NOT NULL,
  sku              TEXT,
  description      TEXT,
  volume           TEXT,
  weight           TEXT,
  pack_size        INTEGER,
  unit_price       REAL    NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  min_order_qty    INTEGER NOT NULL DEFAULT 1 CHECK (min_order_qty > 0),
  stock_status     TEXT    NOT NULL DEFAULT 'in_stock'
                     CHECK (stock_status IN ('in_stock','on_order','out_of_stock')),
  image_url        TEXT,
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at       TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE cart_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty        INTEGER NOT NULL CHECK (qty > 0),
  added_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, product_id)
);

CREATE TABLE favorites (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  added_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, product_id)
);

CREATE TABLE orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number     TEXT    NOT NULL UNIQUE,
  store_profile_id INTEGER NOT NULL REFERENCES store_profiles(id),
  address_id       INTEGER REFERENCES store_addresses(id),
  status           TEXT    NOT NULL DEFAULT 'new'
                     CHECK (status IN ('new','accepted','rejected','in_delivery','completed','cancelled')),
  total_amount     REAL    NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  customer_comment TEXT,
  cancel_deadline  TEXT,     -- ISO datetime: created_at + 15 minutes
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

-- ============================================================
-- 3. Indexes
-- ============================================================
CREATE INDEX idx_users_tg_id            ON users(tg_id);
CREATE INDEX idx_managers_tg_id         ON managers(tg_id);
CREATE INDEX idx_managers_status        ON managers(status);
CREATE INDEX idx_store_profiles_user    ON store_profiles(user_id);
CREATE INDEX idx_store_addresses_prof   ON store_addresses(store_profile_id);
CREATE INDEX idx_subcategories_cat      ON subcategories(category_id);
CREATE INDEX idx_products_cat           ON products(category_id);
CREATE INDEX idx_products_subcat        ON products(subcategory_id);
CREATE INDEX idx_cart_items_user        ON cart_items(user_id);
CREATE INDEX idx_favorites_user         ON favorites(user_id);
CREATE INDEX idx_orders_profile         ON orders(store_profile_id);
CREATE INDEX idx_orders_status          ON orders(status);
CREATE INDEX idx_order_items_order      ON order_items(order_id);
