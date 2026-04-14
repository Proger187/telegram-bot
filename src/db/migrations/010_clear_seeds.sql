-- Clear all seeded data so the database starts empty
DELETE FROM products;
DELETE FROM subcategories;
DELETE FROM categories;
DELETE FROM distributor_managers;
DELETE FROM distributors;
-- Reset autoincrement counters
DELETE FROM sqlite_sequence WHERE name IN ('products','subcategories','categories','distributor_managers','distributors');
