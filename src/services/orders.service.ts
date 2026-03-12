import Database from 'better-sqlite3';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type OrderV2ItemInput = {
  productId: number;
  qty: number;
  unitPrice: number;
};

export type CreateOrderV2Input = {
  storeProfileId: number;
  distributorId: number;
  deliveryAddressId: number | null;
  customerComment: string | null;
  items: OrderV2ItemInput[];
};

export type CreateOrderV2Result = {
  orderId: number;
  orderNumber: string;
  totalAmount: number;
  distributorId: number;
};

// ---------------------------------------------------------------------------
// OrdersService
// ---------------------------------------------------------------------------

export class OrdersService {
  constructor(private readonly db: Database.Database) {}

  /**
   * Creates one order (for one distributor) plus its order_items in a single
   * transaction.  order_number is auto-generated as ORD-YYYYMMDD-<id padded>.
   * Status is immediately set to 'transmitted' after insert.
   */
  createOrder(input: CreateOrderV2Input): CreateOrderV2Result {
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new Error('Order must contain at least one item.');
    }

    const totalAmount = input.items.reduce(
      (sum, item) => sum + item.qty * item.unitPrice,
      0,
    );

    const run = this.db.transaction((): CreateOrderV2Result => {
      // 1. Insert order with placeholder order_number
      const insertOrder = this.db.prepare(`
        INSERT INTO orders (
          order_number, store_profile_id, distributor_id, delivery_address_id,
          total_amount, customer_comment, status
        ) VALUES (
          'ORD-TMP', ?, ?, ?,
          ?, ?, 'transmitted'
        )
      `);

      const r = insertOrder.run(
        input.storeProfileId,
        input.distributorId,
        input.deliveryAddressId ?? null,
        totalAmount,
        input.customerComment ?? null,
      );

      const orderId = Number(r.lastInsertRowid);

      // 2. Update order_number to ORD-YYYYMMDD-XXXX
      const today = new Date();
      const yyyymmdd =
        today.getFullYear().toString() +
        String(today.getMonth() + 1).padStart(2, '0') +
        String(today.getDate()).padStart(2, '0');
      const orderNumber = `ORD-${yyyymmdd}-${String(orderId).padStart(4, '0')}`;

      this.db
        .prepare(`UPDATE orders SET order_number = ? WHERE id = ?`)
        .run(orderNumber, orderId);

      // 3. Insert order_items
      const insertItem = this.db.prepare(`
        INSERT INTO order_items (order_id, product_id, qty, unit_price, total_price)
        VALUES (?, ?, ?, ?, ?)
      `);

      for (const item of input.items) {
        insertItem.run(
          orderId,
          item.productId,
          item.qty,
          item.unitPrice,
          item.qty * item.unitPrice,
        );
      }

      return { orderId, orderNumber, totalAmount, distributorId: input.distributorId };
    });

    return run();
  }
}