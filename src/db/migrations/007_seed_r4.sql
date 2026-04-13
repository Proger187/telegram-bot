-- Migration 007: Seed R4 — single-distributor catalog (tech products with images).
-- No BEGIN/COMMIT — runner wraps in db.transaction().

INSERT INTO categories (name, sort_order) VALUES
  ('Смартфоны',  1),   -- id=1
  ('Ноутбуки',   2),   -- id=2
  ('Аксессуары', 3);   -- id=3

INSERT INTO subcategories (category_id, name, sort_order) VALUES
  (1, 'Apple',   1),   -- id=1
  (1, 'Android', 2),   -- id=2
  (2, 'Dell',    1),   -- id=3
  (2, 'HP',      2),   -- id=4
  (3, 'Чехлы',   1),   -- id=5
  (3, 'Зарядки', 2);   -- id=6

INSERT INTO products
  (category_id, subcategory_id, name, sku, unit_price, min_order_qty,
   stock_status, image_url, is_active)
VALUES
  (1, 1, 'Apple iPhone 17 Pro 256GB Deep Blue', 'TC-IP17PRO-256',  89900, 1, 'in_stock', 'images/Apple-iPhone-17-Pro-Deep-Blue.webp', 1),
  (1, 2, 'Huawei Pura 80 Pro 512GB Black',      'TC-HW-PURA80',    74900, 1, 'in_stock', 'images/Huawei.jpg',                         1),
  (2, 3, 'Dell XPS 15 i7 16GB/512GB',           'TC-DELL-XPS15',  129900, 1, 'in_stock', 'images/Dell.jpg',                           1),
  (2, 4, 'HP EliteBook 840 G11 i5 16GB',        'TC-HP-EB840',     95900, 1, 'in_stock', NULL,                                        1),
  (1, 1, 'Apple iPhone 16 128GB Black',          'TC-IP16-128',     69900, 1, 'in_stock', NULL,                                        1),
  (1, 2, 'Samsung Galaxy S25 Ultra 256GB',       'TC-SS-S25U',      84900, 1, 'in_stock', NULL,                                        1),
  (3, 5, 'Чехол Apple iPhone 17 Pro силикон',    'TC-CASE-IP17',    2900,  1, 'in_stock', NULL,                                        1),
  (3, 6, 'Зарядное устройство 65W USB-C',        'TC-CHG-65W',      3900,  1, 'in_stock', NULL,                                        1),
  (3, 6, 'Кабель USB-C Lightning 1.5м',          'TC-CBL-UCL15',    1900,  5, 'in_stock', NULL,                                        1);
