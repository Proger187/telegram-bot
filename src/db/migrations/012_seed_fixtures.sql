-- Seed fixtures for EY Group (distributor_id = 1).
-- Safe to re-run: INSERT OR IGNORE prevents duplicates.
-- Distributor row must already exist (created via admin panel or migration 004_seed_v2).
-- No BEGIN/COMMIT — migration runner wraps in db.transaction().

-- ============================================================
-- Ensure EY Group distributor exists (id will be auto-assigned;
-- adjust INSERT OR IGNORE to use name-based lookup if needed)
-- ============================================================

INSERT OR IGNORE INTO distributors (id, name, description, commission_percent, is_active, admin_chat_id)
VALUES (1, 'EY Group', 'Дистрибьютор товаров EY Group', 5.0, 1, NULL);

-- ============================================================
-- Categories for EY Group (distributor_id = 1)
-- ============================================================

INSERT OR IGNORE INTO categories (distributor_id, name, sort_order, is_active) VALUES
  (1, 'Напитки',              1, 1),
  (1, 'Снеки и кондитерские', 2, 1),
  (1, 'Молочная продукция',   3, 1),
  (1, 'Бытовая химия',        4, 1);

-- ============================================================
-- Subcategories (reference categories by name-safe IDs)
-- We use SELECT to be safe with auto-assigned IDs.
-- ============================================================

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Газированные напитки', 1, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Напитки';

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Соки и нектары', 2, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Напитки';

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Вода питьевая', 3, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Напитки';

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Чипсы и сухарики', 1, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Снеки и кондитерские';

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Печенье и вафли', 2, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Снеки и кондитерские';

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Молоко и кефир', 1, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Молочная продукция';

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Йогурты и десерты', 2, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Молочная продукция';

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Порошки и гели', 1, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Бытовая химия';

INSERT OR IGNORE INTO subcategories (category_id, name, sort_order, is_active)
SELECT id, 'Средства для посуды', 2, 1 FROM categories
WHERE distributor_id = 1 AND name = 'Бытовая химия';
