import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { decodeOrderActionV2 } from '../utils/callback';
import { ShopActionService } from '../../services/shop-action.service';
import { createLogger } from '../../utils/logger';

const log = createLogger('shop.actions');

/**
 * Returns true when `data` is a v2 order-action callback: oa:<orderId>:<action>
 */
export function isShopActionCallback(data: string): boolean {
  return decodeOrderActionV2(data) !== null;
}

/**
 * Handle an order-action callback from a distributor manager.
 *
 * Responsibilities:
 *  1. Decode the oa:<orderId>:<action> payload.
 *  2. Verify the sender is authorised (manager for that distributor or admin).
 *  3. Update order status in DB.
 *  4. Notify the buyer.
 *  5. Edit the original notification message (remove action buttons, show new status).
 *
 * @returns true  callback was consumed.
 */
export async function handleShopAction(
  bot: Telegraf<Context>,
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<boolean> {
  const decoded = decodeOrderActionV2(data);
  if (!decoded) return false;

  const senderTgId = ctx.from?.id;
  if (!senderTgId) {
    await ctx.answerCbQuery('Не удалось определить пользователя.', { show_alert: true });
    return true;
  }

  const service = new ShopActionService(db);

  try {
    const result = await service.applyAction(
      bot,
      decoded.orderId,
      decoded.action,
      senderTgId,
    );

    await ctx.answerCbQuery(
      `Заказ #${result.orderNumber}  ${result.statusLabel}`,
    );

    // Edit the original manager notification to remove the action buttons
    // and show the updated status inline.
    try {
      await ctx.editMessageText(result.updatedText, { parse_mode: 'HTML' });
    } catch {
      // Message too old, deleted, or in a different context  send a new message.
      const chatId = ctx.chat?.id ?? senderTgId;
      await bot.telegram.sendMessage(String(chatId), result.updatedText, {
        parse_mode: 'HTML',
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Неизвестная ошибка';
    await ctx.answerCbQuery(message, { show_alert: true });
    log.error('handleShopAction error:', err);
  }

  return true;
}