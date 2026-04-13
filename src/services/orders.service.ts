import Database from 'better-sqlite3';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CartItem = {
  product_id: number;
  qty: number;
  unit_price: number;
};

export interface CreateOrderResult {
  orderId: number;
  orderNumber: string;
  totalAmount: number;
}

// ---------------------------------------------------------------------------
// OrdersService
// ---------------------------------------------------------------------------

export class OrdersService {
  constructor(private readonly db: Database.Database) {}

  /**
   * Creates one order plus its order_items in a single transaction.
   * order_number is auto-generated as ORD-YYYYMMDD-<id padded to 4 digits>.
   * cancel_deadline is set to now + 15 minutes.
   */
  createOrder(
    storeProfileId: number,
    addressId: number | null,
    cartItems: CartItem[],
    customerComment: string | null,
  ): CreateOrderResult {
    if (!Array.isArray(cartItems) || cartItems.length === 0) {
      throw new Error('Order must contain at least one item.');
    }

    const totalAmount = cartItems.reduce(
      (sum, item) => sum + item.qty * item.unit_price,
      0,
    );

    const cancelDeadline = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const run = this.db.transaction((): CreateOrderResult => {
      // 1. Insert order with placeholder order_number
      const r = this.db.prepare(`
        INSERT INTO orders (
          order_number, store_profile_id, address_id,
          total_amount, customer_comment, cancel_deadline, status
        ) VALUES (
          'ORD-TMP', ?, ?,
          ?, ?, ?, 'new'
        )
      `).run(
        storeProfileId,
        addressId ?? null,
        totalAmount,
        customerComment ?? null,
        cancelDeadline,
      );

      const orderId = Number(r.lastInsertRowid);

      // 2. Update order_number to ORD-YYYYMMDD-XXXX
      const today = new Date();
      const yyyymmdd =
        today.getFullYear().toString() +
        String(today.getMonth() + 1).padStart(2, '0') +
        String(today.getDate()).padStart(2, '0');
      const orderNumber = `ORD-${yyyymmdd}-${String(orderId).padStart(4, '0')}`;

      this.db.prepare(`UPDATE orders SET order_number = ? WHERE id = ?`).run(orderNumber, orderId);

      // 3. Insert order_items
      const insertItem = this.db.prepare(`
        INSERT INTO order_items (order_id, product_id, qty, unit_price, total_price)
        VALUES (?, ?, ?, ?, ?)
      `);

      for (const item of cartItems) {
        insertItem.run(
          orderId,
          item.product_id,
          item.qty,
          item.unit_price,
          item.qty * item.unit_price,
        );
      }

      return { orderId, orderNumber, totalAmount };
    });

    return run();
  }
}