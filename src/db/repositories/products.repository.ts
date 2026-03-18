import Database from 'better-sqlite3';

export type ProductEntity = {
  id: number;
  distributor_id: number;
  category_id: number;
  subcategory_id: number;
  brand_id: number | null;
  name: string;
  sku: string | null;
  barcode: string | null;
  description: string | null;
  volume: string | null;
  weight: string | null;
  alcohol_content: string | null;
  pack_size: number | null;
  unit_price: number;
  box_price: number | null;
  min_order_qty: number;
  stock_status: 'in_stock' | 'on_order' | 'out_of_stock';
  country_of_origin: string | null;
  image_url: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
  taste: string | null;
  color: string | null;
  expiry_days: number | null;
};

const COLS = [
  'id', 'distributor_id', 'category_id', 'subcategory_id', 'brand_id',
  'name', 'sku', 'barcode', 'description', 'volume', 'weight',
  'alcohol_content', 'pack_size', 'unit_price', 'box_price',
  'min_order_qty', 'stock_status', 'country_of_origin', 'image_url',
  'is_active', 'created_at', 'updated_at', 'taste', 'color', 'expiry_days',
].join(', ');

export class ProductsRepository {
  constructor(private readonly db: Database.Database) {}

  listBySubcategory(subcategoryId: number, brandId?: number): ProductEntity[] {
    if (brandId !== undefined) {
      return this.db
        .prepare(
          `SELECT ${COLS} FROM products WHERE subcategory_id = ? AND brand_id = ? AND is_active = 1 ORDER BY name`,
        )
        .all(subcategoryId, brandId) as ProductEntity[];
    }
    return this.db
      .prepare(
        `SELECT ${COLS} FROM products WHERE subcategory_id = ? AND is_active = 1 ORDER BY name`,
      )
      .all(subcategoryId) as ProductEntity[];
  }

  listByDistributor(distributorId: number): ProductEntity[] {
    return this.db
      .prepare(
        `SELECT ${COLS} FROM products WHERE distributor_id = ? AND is_active = 1 ORDER BY name`,
      )
      .all(distributorId) as ProductEntity[];
  }

  findById(id: number): ProductEntity | null {
    const row = this.db
      .prepare(`SELECT ${COLS} FROM products WHERE id = ? LIMIT 1`)
      .get(id) as ProductEntity | undefined;
    return row ?? null;
  }
}
