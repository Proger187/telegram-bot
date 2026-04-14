const Database = require('better-sqlite3');
const db = new Database('./data/bot.sqlite');

db.transaction(() => {
  db.exec('DELETE FROM products');
  db.exec('DELETE FROM subcategories');
  db.exec('DELETE FROM categories');
  db.exec("DELETE FROM sqlite_sequence WHERE name IN ('products','subcategories','categories')");

  db.exec(`
    INSERT INTO categories (name, sort_order) VALUES
      ('Смартфоны',  1),
      ('Ноутбуки',   2),
      ('Аксессуары', 3)
  `);

  db.exec(`
    INSERT INTO subcategories (category_id, name, sort_order) VALUES
      (1, 'Apple',   1),
      (1, 'Android', 2),
      (2, 'Dell',    1),
      (2, 'HP',      2),
      (3, 'Чехлы',   1),
      (3, 'Зарядки', 2)
  `);

  db.exec(`
    INSERT INTO products (category_id, subcategory_id, name, sku, unit_price, min_order_qty, stock_status, image_url, is_active) VALUES
      (1, 1, 'Apple iPhone 17 Pro 256GB Deep Blue', 'TC-IP17PRO-256',  89900, 1, 'in_stock', 'images/Apple-iPhone-17-Pro-Deep-Blue.webp', 1),
      (1, 2, 'Huawei Pura 80 Pro 512GB Black',      'TC-HW-PURA80',    74900, 1, 'in_stock', 'images/Huawei.jpg',                         1),
      (2, 3, 'Dell XPS 15 i7 16GB/512GB',           'TC-DELL-XPS15',  129900, 1, 'in_stock', 'images/Dell.jpg',                           1),
      (2, 4, 'HP EliteBook 840 G11 i5 16GB',        'TC-HP-EB840',     95900, 1, 'in_stock', NULL,                                        1),
      (1, 1, 'Apple iPhone 16 128GB Black',          'TC-IP16-128',     69900, 1, 'in_stock', NULL,                                        1),
      (1, 2, 'Samsung Galaxy S25 Ultra 256GB',       'TC-SS-S25U',      84900, 1, 'in_stock', NULL,                                        1),
      (3, 5, 'Чехол Apple iPhone 17 Pro силикон',    'TC-CASE-IP17',    2900,  1, 'in_stock', NULL,                                        1),
      (3, 6, 'Зарядное устройство 65W USB-C',        'TC-CHG-65W',      3900,  1, 'in_stock', NULL,                                        1),
      (3, 6, 'Кабель USB-C Lightning 1.5м',          'TC-CBL-UCL15',    1900,  5, 'in_stock', NULL,                                        1)
  `);
})();

console.log('✅ Categories:', db.prepare('SELECT id, name FROM categories').all());
console.log('✅ Subcategories:', db.prepare('SELECT id, category_id, name FROM subcategories').all());
console.log('✅ Products:', db.prepare('SELECT id, name, unit_price FROM products').all());
