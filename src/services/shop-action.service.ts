import { Telegraf, Context } from 'telegraf';
import Database from 'better-sqlite3';
import { OrderActionV2 } from '../bot/utils/callback';
import { config } from '../config/env';
import { createLogger } from '../utils/logger';

const log = createLogger('shop-action');

// ---------------------------------------------------------------------------
// Local types matching the v2 orders schema
// ---------------------------------------------------------------------------

type OrderV2Row = {
  id: number;
  order_number: string;
  store_profile_id: number;
  distributor_id: number;
  delivery_address_id: number | null;
  status: string;
  total_amount: number;
  customer_comment: string | null;
  created_at: string;
  updated_at: string;
};

type OrderItemV2Row = {
  qty: number;
  unit_price: number;
  total_price: number;
  product_name: string;
};

// ---------------------------------------------------------------------------
// Status labels for v2 status values
// ---------------------------------------------------------------------------

export const STATUS_LABELS: Record<string, string> = {
  new: 'Новый',
  transmitted: 'Передан дистрибьютору',
  accepted: 'Принят',
  rejected: 'Отклонён',
  in_delivery: 'В доставке',
  completed: 'Выполнен',
  cancelled: 'Отменён',
};

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

export type ShopActionResult = {
  orderNumber: string;
  statusLabel: string;
  /** HTML to replace the original manager notification message */
  updatedText: string;
};

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class ShopActionService {
  constructor(private readonly db: Database.Database) {}

  // --------------------------------------------------------------------------
  // Auth
  // --------------------------------------------------------------------------

  /**
   * Returns true if the sender is:
   *  - An active distributor_manager for the order's distributor, OR
   *  - The configured admin (ADMIN_TG_ID).
   */
  isAuthorised(distributorId: number, senderTgId: number): boolean {
    const manager = this.db
      .prepare(
        `SELECT id FROM distributor_managers
         WHERE distributor_id = ? AND tg_id = ? AND is_active = 1 LIMIT 1`,
      )
      .get(distributorId, String(senderTgId));
    if (manager) return true;

    if (config.ADMIN_TG_ID && String(senderTgId) === config.ADMIN_TG_ID) return true;

    return false;
  }

  // --------------------------------------------------------------------------
  // Main action
  // --------------------------------------------------------------------------

  async applyAction(
    bot: Telegraf<Context>,
    orderId: number,
    action: OrderActionV2,
    senderTgId: number,
  ): Promise<ShopActionResult> {
    const order = this.db
      .prepare(
        `SELECT id, order_number, store_profile_id, distributor_id,
                delivery_address_id, status, total_amount, customer_comment,
                created_at, updated_at
         FROM orders WHERE id = ? LIMIT 1`,
      )
      .get(orderId) as OrderV2Row | undefined;

    if (!order) throw new Error(`Заказ #${orderId} не найден.`);

    if (!this.isAuthorised(order.distributor_id, senderTgId)) {
      throw new Error('У вас нет прав для управления этим заказом.');
    }

    const newStatus = action === 'accept' ? 'accepted' : 'rejected';

    this.db
      .prepare(`UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(newStatus, orderId);

    // Notify buyer (best-effort)
    try {
      const profileRow = this.db
        .prepare(
          `SELECT u.tg_id AS buyer_tg_id
           FROM store_profiles sp
           JOIN users u ON u.id = sp.user_id
           WHERE sp.id = ? LIMIT 1`,
        )
        .get(order.store_profile_id) as { buyer_tg_id: string } | undefined;

      if (profileRow) {
        const buyerText =
          action === 'accept'
            ? `\u2705 \u0412\u0430\u0448 \u0437\u0430\u043a\u0430\u0437 <b>#${order.order_number}</b> \u043f\u0440\u0438\u043d\u044f\u0442 \u0434\u0438\u0441\u0442\u0440\u0438\u0431\u044c\u044e\u0442\u043e\u0440\u043e\u043c. \u041e\u0436\u0438\u0434\u0430\u0439\u0442\u0435 \u0434\u043e\u0441\u0442\u0430\u0432\u043a\u0443.`
            : `\u274c \u0412\u0430\u0448 \u0437\u0430\u043a\u0430\u0437 <b>#${order.order_number}</b> \u0431\u044b\u043b \u043e\u0442\u043a\u043b\u043e\u043d\u0451\u043d. \u041e\u0431\u0440\u0430\u0442\u0438\u0442\u0435\u0441\u044c \u0432 \u043f\u043e\u0434\u0434\u0435\u0440\u0436\u043a\u0443.`;

        await bot.telegram.sendMessage(profileRow.buyer_tg_id, buyerText, {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '\ud83d\udccb \u041c\u043e\u0438 \u0437\u0430\u043a\u0430\u0437\u044b', callback_data: 'menu:myorders' }],
            ],
          },
        });
      }
    } catch (err) {
      log.warn(`Failed to notify buyer for order ${orderId}:`, err);
    }

    const statusLabel = STATUS_LABELS[newStatus] ?? newStatus;
    const updatedText = this.buildUpdatedText(order, newStatus, statusLabel);

    return { orderNumber: order.order_number, statusLabel, updatedText };
  }

  // --------------------------------------------------------------------------
  // Edited message text (no action buttons  status shown inline)
  // --------------------------------------------------------------------------

  private buildUpdatedText(order: OrderV2Row, status: string, statusLabel: string): string {
    const items = this.db
      .prepare(
        `SELECT oi.qty, oi.unit_price, oi.total_price, p.name AS product_name
         FROM order_items oi
         JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = ?`,
      )
      .all(order.id) as OrderItemV2Row[];

    const statusIcon = status === 'accepted' ? '\u2705' : '\u274c';

    const lines: string[] = [
      `\ud83d\uded2 \u0417\u0430\u043a\u0430\u0437 <b>#${escapeHtml(order.order_number)}</b>`,
      `${statusIcon} <b>\u0421\u0442\u0430\u0442\u0443\u0441: ${escapeHtml(statusLabel)}</b>`,
      '',
      `\ud83d\udce6 <b>\u041f\u043e\u0437\u0438\u0446\u0438\u0438:</b>`,
    ];

    for (const item of items) {
      lines.push(
        `  \u2022 ${escapeHtml(item.product_name)} \u00d7 ${item.qty} \u00d7 ${item.unit_price} = <b>${item.total_price.toFixed(2)}</b> \u0441\u043e\u043c`,
      );
    }

    lines.push('', `\ud83d\udcb0 <b>\u0418\u0442\u043e\u0433\u043e: ${order.total_amount.toFixed(2)} \u0441\u043e\u043c</b>`);

    return lines.join('\n');
  }
}

function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}