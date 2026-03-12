-- Seed v2: 2 distributors, 2 categories each, 1 subcategory each category,
-- 3 products per subcategory = 24 products total.
-- No BEGIN/COMMIT — migration runner wraps in db.transaction().

-- ============================================================
-- Distributors
-- ============================================================

INSERT INTO distributors (name, description, commission_percent, is_active, admin_chat_id) VALUES
  ('Акун Дистрибьюшн', 'Поставщик продуктов питания и бытовой химии', 6.0, 1, '6210459682'),
  ('Forester KG',       'Дистрибьютор напитков и снеков',               5.0, 1, '6210459682');

-- ============================================================
-- Distributor managers (both linked to tg_id 6210459682)
-- ============================================================

INSERT INTO distributor_managers (distributor_id, tg_id, full_name, phone, is_active) VALUES
  (1, '6210459682', 'Менеджер Акун',    '+996 700 111 001', 1),
  (2, '6210459682', 'Менеджер Forester', '+996 700 222 002', 1);

-- ============================================================
-- Categories — Акун Дистрибьюшн (id=1)
-- ============================================================

INSERT INTO categories (distributor_id, name, sort_order, is_active) VALUES
  (1, 'Молочная продукция',     1, 1),  -- id=1
  (1, 'Мыломоющие средства',    2, 1);  -- id=2

-- ============================================================
-- Categories — Forester KG (id=2)
-- ============================================================

INSERT INTO categories (distributor_id, name, sort_order, is_active) VALUES
  (2, 'Напитки',  1, 1),  -- id=3
  (2, 'Снеки',    2, 1);  -- id=4

-- ============================================================
-- Subcategories
-- ============================================================

INSERT INTO subcategories (category_id, name, sort_order, is_active) VALUES
  (1, 'Молоко и кефир',         1, 1),  -- id=1  (cat: Молочная продукция)
  (2, 'Порошки и гели',         1, 1),  -- id=2  (cat: Мыломоющие средства)
  (3, 'Газированные напитки',   1, 1),  -- id=3  (cat: Напитки)
  (4, 'Чипсы и сухарики',       1, 1);  -- id=4  (cat: Снеки)

-- ============================================================
-- Products — subcategory 1: Молоко и кефир  (distributor 1)
-- ============================================================

INSERT INTO products
  (distributor_id, category_id, subcategory_id, name, sku, unit_price, min_order_qty,
   stock_status, volume, is_active)
VALUES
  (1, 1, 1, 'Молоко 3.2% «Кыргыз Суусу» 1 л',   'AK-MILK-001', 65.00,  12, 'in_stock', '1 л',     1),
  (1, 1, 1, 'Кефир 2.5% «Белое Золото» 0.9 л',   'AK-KEFIR-001', 55.00, 12, 'in_stock', '0.9 л',   1),
  (1, 1, 1, 'Ряженка 4% «Домашняя» 0.5 л',       'AK-RYAZ-001',  48.00, 12, 'in_stock', '0.5 л',   1);

-- ============================================================
-- Products — subcategory 2: Порошки и гели  (distributor 1)
-- ============================================================

INSERT INTO products
  (distributor_id, category_id, subcategory_id, name, sku, unit_price, min_order_qty,
   stock_status, weight, is_active)
VALUES
  (1, 2, 2, 'Стиральный порошок «Ariel» 3 кг',    'AK-DET-001', 420.00,  6, 'in_stock', '3 кг',   1),
  (1, 2, 2, 'Гель для стирки «Tide» 2 л',          'AK-GEL-001', 390.00,  6, 'in_stock', '2 л',    1),
  (1, 2, 2, 'Кондиционер «Lenor» 1 л',             'AK-CON-001', 185.00, 12, 'in_stock', '1 л',    1);

-- ============================================================
-- Products — subcategory 3: Газированные напитки  (distributor 2)
-- ============================================================

INSERT INTO products
  (distributor_id, category_id, subcategory_id, name, sku, unit_price, min_order_qty,
   stock_status, volume, is_active)
VALUES
  (2, 3, 3, 'Coca-Cola 0.5 л пластик',            'FR-COKE-001',  70.00, 24, 'in_stock', '0.5 л',  1),
  (2, 3, 3, 'Pepsi 0.5 л пластик',                'FR-PEPSI-001', 65.00, 24, 'in_stock', '0.5 л',  1),
  (2, 3, 3, 'Fanta апельсин 0.5 л пластик',       'FR-FANTA-001', 65.00, 24, 'in_stock', '0.5 л',  1);

-- ============================================================
-- Products — subcategory 4: Чипсы и сухарики  (distributor 2)
-- ============================================================

INSERT INTO products
  (distributor_id, category_id, subcategory_id, name, sku, unit_price, min_order_qty,
   stock_status, weight, is_active)
VALUES
  (2, 4, 4, 'Чипсы «Lays» классик 150 г',         'FR-CHIPS-001', 95.00,  12, 'in_stock', '150 г',  1),
  (2, 4, 4, 'Сухарики «3 Корочки» говядина 60 г', 'FR-SUKH-001',  28.00,  24, 'in_stock', '60 г',   1),
  (2, 4, 4, 'Попкорн «Act II» сырный 80 г',       'FR-POPC-001',  55.00,  12, 'in_stock', '80 г',   1);
