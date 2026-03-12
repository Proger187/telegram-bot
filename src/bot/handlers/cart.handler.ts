import { Context } from 'telegraf';
import type { InlineKeyboardMarkup } from 'telegraf/types';
import Database from 'better-sqlite3';
import { CartRepository, CartItemWithProduct } from '../../db/repositories/cart.repository';
import { UsersRepository } from '../../db/repositories/users.repository';
import { startCheckout } from './checkout.callbacks';
import { createLogger } from '../../utils/logger';

const log = createLogger('cart');

export const CB_CART = 'cart';

export function isCartCallback(data: string): boolean {
  return data.startsWith(`${CB_CART}:`);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCartMessage(items: CartItemWithProduct[], total: number): string {
  if (items.length === 0) {
    return '🛒 Ваша корзина пуста.';
  }

  const lines = items.map((item, i) => {
    const subtotal = (item.qty * item.unit_price).toFixed(2);
    return `${i + 1}. ${item.product_name}\n   ${item.qty} × ${item.unit_price.toFixed(2)} = <b>${subtotal} сом</b>`;
  });

  return (
    `🛒 <b>Корзина</b>\n\n` +
    lines.join('\n\n') +
    `\n\n💰 <b>Итого: ${total.toFixed(2)} сом</b>`
  );
}

function cartKeyboard(hasItems: boolean): InlineKeyboardMarkup {
  if (!hasItems) {
    return {
      inline_keyboard: [
        [{ text: '← Продолжить покупки', callback_data: 'cart:continue' }],
      ],
    };
  }
  return {
    inline_keyboard: [
      [{ text: '✅ Оформить заказ', callback_data: 'cart:checkout' }],
      [
        { text: '🗑 Очистить', callback_data: 'cart:clear' },
        { text: '← Продолжить покупки', callback_data: 'cart:continue' },
      ],
    ],
  };
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function handleViewCart(ctx: Context, db: Database.Database): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const usersRepo = new UsersRepository(db);
  const user = usersRepo.findByTgId(tgId);
  if (!user) {
    await ctx.reply('Пожалуйста, начните с /start.');
    return;
  }

  const cartRepo = new CartRepository(db);
  const items = cartRepo.getItems(user.id);
  const total = cartRepo.getTotal(user.id);

  const text = formatCartMessage(items, total);

  if ('callback_query' in ctx) {
    await ctx.editMessageText(text, {
      parse_mode: 'HTML',
      reply_markup: cartKeyboard(items.length > 0),
    });
  } else {
    await ctx.reply(text, {
      parse_mode: 'HTML',
      reply_markup: cartKeyboard(items.length > 0),
    });
  }
}

export async function handleCartCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const action = data.slice(`${CB_CART}:`.length); // e.g. "view", "clear", "checkout", "continue"

  if (action === 'view') {
    await handleViewCart(ctx, db);
    return;
  }

  if (action === 'clear') {
    const usersRepo = new UsersRepository(db);
    const user = usersRepo.findByTgId(tgId);
    if (!user) {
      await ctx.answerCbQuery('Пользователь не найден.');
      return;
    }
    const cartRepo = new CartRepository(db);
    cartRepo.clearCart(user.id);
    await ctx.answerCbQuery('🗑 Корзина очищена.');
    // Refresh the cart view in place
    try {
      await ctx.editMessageText('🛒 Ваша корзина пуста.', {
        parse_mode: 'HTML',
        reply_markup: cartKeyboard(false),
      });
    } catch {
      await ctx.reply('🛒 Ваша корзина пуста.');
    }
    return;
  }

  if (action === 'continue') {
    await ctx.answerCbQuery();
    await ctx.reply('Выберите товар из каталога: /catalog');
    return;
  }

  if (action === 'checkout') {
    await ctx.answerCbQuery();
    await startCheckout(ctx, db);
    return;
  }

  log.warn(`Unknown cart callback action: ${action}`);
  await ctx.answerCbQuery();
}
