-- Seed sample taste/color/expiry_days values for a few products
UPDATE products SET taste = 'Апельсин',  color = 'Оранжевый', expiry_days = 365
WHERE name LIKE '%Fanta%' LIMIT 1;

UPDATE products SET taste = 'Классический', color = 'Коричневый', expiry_days = 365
WHERE name LIKE '%Coca-Cola%' LIMIT 1;

UPDATE products SET taste = 'Солёный', expiry_days = 180
WHERE name LIKE '%Chips%' OR name LIKE '%Чипсы%' LIMIT 1;
