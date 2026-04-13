import Database from 'better-sqlite3';

export type ProductEntity = {
  id: number;
  category_id: number;
  subcategory_id: number;
  name: string;
  sku: string | null;
  description: string | null;
  volume: string | null;
  weight: string | null;
  pack_size: number | null;
  unit_price: number;
  min_order_qty: number;
  stock_status: string;
  image_url: string | null;
  is_active: number;
};

const COLS = [
  'id', 'category_id', 'subcategory_id',
  'name', 'sku', 'description', 'volume', 'weight',
  'pack_size', 'unit_price',
  'min_order_qty', 'stock_status', 'image_url',
  'is_active',
].join(', ');

export class ProductsRepository {
  constructor(private readonly db: Database.Database) {}

  listBySubcategory(subcategoryId: number): ProductEntity[] {
    return this.db
      .prepare(
        `SELECT ${COLS} FROM products WHERE subcategory_id = ? AND is_active = 1 ORDER BY name`,
      )
      .all(subcategoryId) as ProductEntity[];
  }

  findById(id: number): ProductEntity | null {
    const row = this.db
      .prepare(`SELECT ${COLS} FROM products WHERE id = ? LIMIT 1`)
      .get(id) as ProductEntity | undefined;
    return row ?? null;
  }
}
