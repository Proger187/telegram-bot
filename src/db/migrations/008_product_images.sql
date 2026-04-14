-- 008: product_images table for multi-photo support

CREATE TABLE IF NOT EXISTS product_images (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  file_id     TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
