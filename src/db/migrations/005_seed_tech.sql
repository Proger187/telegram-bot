-- Migration 005: Clear all seed data, add tech products with local images.
-- No BEGIN/COMMIT — migration runner wraps in db.transaction().

-- ============================================================
-- 1. Clear all existing seed data in reverse FK order
-- ============================================================

DELETE FROM billing_reports;
DELETE FROM notifications_log;
DELETE FROM order_items;
DELETE FROM orders;
DELETE FROM cart_items;
DELETE FROM favorites;
DELETE FROM products;
DELETE FROM brands;
DELETE FROM subcategories;
DELETE FROM categories;
DELETE FROM distributor_managers;
DELETE FROM distributors;

-- Reset AUTOINCREMENT counters so IDs restart from 1
DELETE FROM sqlite_sequence WHERE name IN (
  'distributors', 'distributor_managers', 'categories', 'subcategories',
  'brands', 'products', 'orders', 'order_items',
  'billing_reports', 'cart_items', 'favorites', 'notifications_log'
);

-- ============================================================
-- 2. Distributor
-- ============================================================

INSERT INTO distributors (name, description, commission_percent, is_active, admin_chat_id) VALUES
  ('TechCom KG', 'Поставщик электроники и гаджетов', 5.0, 1, '6210459682');  -- id=1

INSERT INTO distributor_managers (distributor_id, tg_id, full_name, phone, is_active) VALUES
  (1, '6210459682', 'Менеджер TechCom', '+996 700 333 003', 1);

-- ============================================================
-- 3. Categories
-- ============================================================

INSERT INTO categories (distributor_id, name, sort_order, is_active) VALUES
  (1, 'Смартфоны', 1, 1),   -- id=1
  (1, 'Ноутбуки',  2, 1);   -- id=2

-- ============================================================
-- 4. Subcategories
-- ============================================================

INSERT INTO subcategories (category_id, name, sort_order, is_active) VALUES
  (1, 'Apple',   1, 1),  -- id=1
  (1, 'Huawei',  2, 1),  -- id=2
  (2, 'Dell',    1, 1);  -- id=3

-- ============================================================
-- 5. Brands
-- ============================================================

INSERT INTO brands (subcategory_id, name, is_active) VALUES
  (1, 'Apple',   1),  -- id=1
  (2, 'Huawei',  1),  -- id=2
  (3, 'Dell',    1);  -- id=3

-- ============================================================
-- 6. Products (with local image paths)
-- ============================================================

INSERT INTO products
  (distributor_id, category_id, subcategory_id, brand_id, name, sku,
   unit_price, min_order_qty, stock_status, is_active, image_url)
VALUES
  (1, 1, 1, 1,
   'Apple iPhone 17 Pro 256GB Deep Blue',
   'TC-IP17PRO-256-DB',
   89900.00, 1, 'in_stock', 1,
   'images/Apple-iPhone-17-Pro-Deep-Blue.webp'),

  (1, 1, 2, 2,
   'Huawei Pura 80 Pro 512GB Black',
   'TC-HW-PURA80-512',
   74900.00, 1, 'in_stock', 1,
   'images/Huawei.jpg'),

  (1, 2, 3, 3,
   'Dell XPS 15 i7 16GB/512GB',
   'TC-DELL-XPS15-I7',
   129900.00, 1, 'in_stock', 1,
   'images/Dell.jpg');
