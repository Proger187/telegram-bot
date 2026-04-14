-- 010: Clear seeded categories, subcategories, products so DB starts clean.
DELETE FROM products;
DELETE FROM subcategories;
DELETE FROM categories;
-- Reset autoincrement counters
DELETE FROM sqlite_sequence WHERE name IN ('products','subcategories','categories');
