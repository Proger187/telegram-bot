import Database from 'better-sqlite3';

export type FavoriteWithProduct = {
  id: number;
  user_id: number;
  product_id: number;
  added_at: string;
  product_name: string;
  unit_price: number;
  stock_status: string;
  distributor_id: number;
  image_url: string | null;
  min_order_qty: number;
};

export class FavoritesRepository {
  constructor(private readonly db: Database.Database) {}

  add(userId: number, productId: number): void {
    this.db
      .prepare('INSERT OR IGNORE INTO favorites (user_id, product_id) VALUES (?, ?)')
      .run(userId, productId);
  }

  remove(userId: number, productId: number): void {
    this.db
      .prepare('DELETE FROM favorites WHERE user_id = ? AND product_id = ?')
      .run(userId, productId);
  }

  isFavorite(userId: number, productId: number): boolean {
    const row = this.db
      .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND product_id = ?')
      .get(userId, productId);
    return row !== undefined;
  }

  count(userId: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM favorites WHERE user_id = ?')
      .get(userId) as { cnt: number };
    return row.cnt;
  }

  list(userId: number): FavoriteWithProduct[] {
    return this.db
      .prepare(
        `SELECT f.id, f.user_id, f.product_id, f.added_at,
                p.name AS product_name, p.unit_price, p.stock_status,
                p.distributor_id, p.image_url, p.min_order_qty
         FROM favorites f
         JOIN products p ON p.id = f.product_id
         WHERE f.user_id = ?
         ORDER BY f.added_at DESC`,
      )
      .all(userId) as FavoriteWithProduct[];
  }
}
