-- Migration 003: Full schema redesign per spec (section 18)
-- Replaces the minimal prototype with the proper domain model.
-- No BEGIN/COMMIT — the migration runner wraps this in db.transaction().

-- ============================================================
-- 1. Drop old tables in reverse FK order
-- ============================================================

DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS shops;
DROP TABLE IF EXISTS users;

-- ============================================================
-- 2. Core user table
-- ============================================================

CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id      TEXT    NOT NULL UNIQUE,
  username   TEXT,
  role       TEXT    CHECK (role IN ('shop_owner', 'distributor_manager', 'admin')),
  full_name  TEXT,
  created_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 3. Shop (buyer) profile
-- ============================================================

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

-- ============================================================
-- 4. Distributor companies
-- ============================================================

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

CREATE TABLE distributor_managers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id  INTEGER NOT NULL REFERENCES distributors(id) ON DELETE CASCADE,
  tg_id           TEXT    NOT NULL,
  full_name       TEXT,
  phone           TEXT,
  is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

-- ============================================================
-- 5. Product catalog hierarchy
-- ============================================================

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
  barcode           TEXT,
  description       TEXT,
  volume            TEXT,
  weight            TEXT,
  alcohol_content   TEXT,
  pack_size         INTEGER,
  unit_price        REAL    NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  box_price         REAL,
  min_order_qty     INTEGER NOT NULL DEFAULT 1 CHECK (min_order_qty > 0),
  stock_status      TEXT    NOT NULL DEFAULT 'in_stock'
                      CHECK (stock_status IN ('in_stock', 'on_order', 'out_of_stock')),
  country_of_origin TEXT,
  image_url         TEXT,
  is_active         INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at        TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 6. Cart
-- ============================================================

CREATE TABLE cart_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty         INTEGER NOT NULL CHECK (qty > 0),
  added_at    TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, product_id)
);

-- ============================================================
-- 7. Orders
-- ============================================================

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

-- ============================================================
-- 8. Notifications log
-- ============================================================

CREATE TABLE notifications_log (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id        INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  receiver_type   TEXT    NOT NULL,
  receiver_tg_id  TEXT,
  status          TEXT    NOT NULL DEFAULT 'sent',
  sent_at         TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- 9. Billing
-- ============================================================

CREATE TABLE billing_reports (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  distributor_id     INTEGER NOT NULL REFERENCES distributors(id),
  period_month       TEXT    NOT NULL,
  total_turnover     REAL    NOT NULL DEFAULT 0,
  commission_percent REAL    NOT NULL DEFAULT 5.0,
  commission_amount  REAL    NOT NULL DEFAULT 0,
  invoice_status     TEXT    NOT NULL DEFAULT 'pending',
  created_at         TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (distributor_id, period_month)
);

-- ============================================================
-- 10. Favourites
-- ============================================================

CREATE TABLE favorites (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  added_at    TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, product_id)
);

-- ============================================================
-- 11. Indexes
-- ============================================================

CREATE INDEX idx_users_tg_id               ON users(tg_id);
CREATE INDEX idx_users_role                ON users(role);
CREATE INDEX idx_store_profiles_user_id    ON store_profiles(user_id);
CREATE INDEX idx_store_addresses_profile   ON store_addresses(store_profile_id);
CREATE INDEX idx_dist_managers_dist        ON distributor_managers(distributor_id);
CREATE INDEX idx_dist_managers_tg_id       ON distributor_managers(tg_id);
CREATE INDEX idx_categories_distributor    ON categories(distributor_id);
CREATE INDEX idx_subcategories_category    ON subcategories(category_id);
CREATE INDEX idx_brands_subcategory        ON brands(subcategory_id);
CREATE INDEX idx_products_distributor      ON products(distributor_id);
CREATE INDEX idx_products_subcategory      ON products(subcategory_id);
CREATE INDEX idx_products_brand            ON products(brand_id);
CREATE INDEX idx_cart_items_user           ON cart_items(user_id);
CREATE INDEX idx_orders_store_profile      ON orders(store_profile_id);
CREATE INDEX idx_orders_distributor        ON orders(distributor_id);
CREATE INDEX idx_orders_status             ON orders(status);
CREATE INDEX idx_orders_billing_month      ON orders(billing_month);
CREATE INDEX idx_order_items_order         ON order_items(order_id);
CREATE INDEX idx_notifications_order       ON notifications_log(order_id);
CREATE INDEX idx_billing_distributor       ON billing_reports(distributor_id);
CREATE INDEX idx_favorites_user            ON favorites(user_id);
