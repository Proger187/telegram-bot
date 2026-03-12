import Database from 'better-sqlite3';

export type CartItemWithProduct = {
  id: number;
  user_id: number;
  product_id: number;
  qty: number;
  added_at: string;
  // joined from products
  product_name: string;
  unit_price: number;
  min_order_qty: number;
  stock_status: 'in_stock' | 'on_order' | 'out_of_stock';
  distributor_id: number;
};

export class CartRepository {
  constructor(private readonly db: Database.Database) {}

  /** Upsert: if (user_id, product_id) already exists, add qty on top. */
  addItem(userId: number, productId: number, qty: number): void {
    this.db
      .prepare(
        `INSERT INTO cart_items (user_id, product_id, qty, added_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, product_id)
         DO UPDATE SET qty = qty + excluded.qty`,
      )
      .run(userId, productId, qty);
  }

  removeItem(userId: number, productId: number): void {
    this.db
      .prepare(`DELETE FROM cart_items WHERE user_id = ? AND product_id = ?`)
      .run(userId, productId);
  }

  clearCart(userId: number): void {
    this.db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(userId);
  }

  getItems(userId: number): CartItemWithProduct[] {
    return this.db
      .prepare(
        `SELECT ci.id, ci.user_id, ci.product_id, ci.qty, ci.added_at,
                p.name  AS product_name,
                p.unit_price,
                p.min_order_qty,
                p.stock_status,
                p.distributor_id
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         WHERE ci.user_id = ?
         ORDER BY ci.added_at`,
      )
      .all(userId) as CartItemWithProduct[];
  }

  getTotal(userId: number): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(ci.qty * p.unit_price), 0) AS total
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         WHERE ci.user_id = ?`,
      )
      .get(userId) as { total: number };
    return row.total;
  }
}
