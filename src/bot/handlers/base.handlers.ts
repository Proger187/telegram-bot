import { Telegraf, Context } from 'telegraf';
import Database from 'better-sqlite3';
import { handleFlowCallback, handleFlowText, isFlowCallback } from '../flows/order.flow';
import {
  handleStart,
  handleCatalog,
  handleHelp,
  handleMyOrders,
  handleMenuCallback,
} from './commands';
import { handleShopAction, isShopActionCallback } from './shop.actions';
import { handleMyOrdersCallback, isMyOrdersCallback } from './myorders';
import { isRoleCallback, handleRoleCallback, isManagerFsmActive, handleManagerFsmText } from './role.handler';
import {
  isRegistrationCallback,
  handleRegistrationCallback,
  handleRegistrationText,
} from '../flows/registration.flow';
import {
  isProfileCallback,
  handleProfileCallback,
  handleProfileText,
  isAddAddrActive,
  handleMyProfile,
} from './profile.handler';
import { isCartCallback, handleCartCallback } from './cart.handler';
import { isCheckoutCallback, isCheckoutTextActive, handleCheckoutText, handleCheckoutCallback } from './checkout.callbacks';
import { isFavoriteCallback, handleFavoriteCallback, handleFavorites } from './favorites.handler';
import {
  isAdminCallback,
  isAdminFsmActive,
  handleAdminCallback,
  handleAdminCommand,
  handleAdminText,
} from './admin.handler';
import { config } from '../../config/env';
import { createLogger } from '../../utils/logger';

const log = createLogger('handlers');

/** Wraps a handler so any uncaught error replies with a friendly message. */
async function safeHandle(
  ctx: Context,
  label: string,
  fn: () => Promise<void | boolean>,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    log.error(`${label} failed:`, err);
    try {
      await ctx.reply('😔 Что-то пошло не так. Попробуйте позже или начните заново: /start');
    } catch {
      // reply itself can fail if the chat is closed; silently ignore
    }
  }
}

export function registerBaseHandlers(
  bot: Telegraf<Context>,
  db: Database.Database,
): void {
  // /start
  bot.start(async (ctx) => safeHandle(ctx, '/start', () => handleStart(ctx, db)));

  // /help
  bot.help(async (ctx) => safeHandle(ctx, '/help', () => handleHelp(ctx)));

  // /catalog
  bot.command('catalog', async (ctx) => safeHandle(ctx, '/catalog', () => handleCatalog(ctx, db)));

  // /myorders
  bot.command('myorders', async (ctx) => safeHandle(ctx, '/myorders', () => handleMyOrders(ctx, db)));

  // /admin
  bot.command('admin', async (ctx) => safeHandle(ctx, '/admin', () => handleAdminCommand(ctx, db)));

  // Free-text → checkout comment → profile add-address mini-FSM → registration FSM → order flow
  bot.on('text', async (ctx) => {
    const text = ctx.message.text;
    if (text.startsWith('/')) return;
    const tgIdText = ctx.from.id;
    if (isAdminFsmActive(tgIdText)) {
      if (await handleAdminText(ctx, tgIdText, text, db)) return;
    }
    if (isManagerFsmActive(tgIdText)) {
      if (await handleManagerFsmText(ctx, tgIdText, text, db, bot)) return;
    }
    if (text === '⭐ Избранное') {
      await safeHandle(ctx, 'favorites', () => handleFavorites(ctx, db));
      return;
    }
    // Navigation guard: main keyboard buttons
    if (text === '📦 Заказать') {
      await safeHandle(ctx, 'заказать', () => handleCatalog(ctx, db));
      return;
    }
    if (text === '📋 Мои заказы') {
      await safeHandle(ctx, 'myorders', () => handleMyOrders(ctx, db));
      return;
    }
    if (text === '👤 Мои данные') {
      await safeHandle(ctx, 'profile', () => handleMyProfile(ctx, db));
      return;
    }
    if (text === '❓ Поддержка') {
      const contact = config.SUPPORT_CONTACT ?? '@support';
      await ctx.reply(
        `🤝 <b>Поддержка</b>

Если у вас есть вопросы или проблемы, обратитесь к нашей команде:
${contact}`,
        { parse_mode: 'HTML' },
      );
      return;
    }
    if (isCheckoutTextActive(ctx.from.id)) {
      if (await handleCheckoutText(ctx, ctx.from.id, text, db)) return;
    }
    if (isAddAddrActive(ctx.from.id)) {
      if (await handleProfileText(ctx, ctx.from.id, text, db)) return;
    }
    if (await handleRegistrationText(ctx, ctx.from.id, text, db, bot)) return;
    await safeHandle(ctx, 'text', () => handleFlowText(bot, ctx, text, db));
  });

  // ------------------------------------------------------------------
  // Callback query router
  // ------------------------------------------------------------------
  bot.on('callback_query', async (ctx) => {
    const data =
      ctx.callbackQuery && 'data' in ctx.callbackQuery ? ctx.callbackQuery.data : '';

    await safeHandle(ctx, `cb:${data.slice(0, 20)}`, async () => {
      // 0. Выбор роли (role:*)
      if (isRoleCallback(data)) {
        await handleRoleCallback(ctx, data, db, bot);
        return;
      }

      // 0b. Шаги регистрации магазина (reg:*)
      if (await handleRegistrationCallback(ctx, data, db, bot)) return;

      // 0c. Профиль и адреса (profile:*)
      if (isProfileCallback(data)) {
        await handleProfileCallback(ctx, data, db);
        return;
      }

      // 1. Корзина (cart:*)
      if (isCartCallback(data)) {
        await handleCartCallback(ctx, data, db);
        return;
      }

      // 1b. Оформление заказа (ck:*) — not already routed through isFlowCallback
      if (isCheckoutCallback(data)) {
        await handleCheckoutCallback(bot, ctx, data, db);
        return;
      }

      // 2. Кнопки главного меню (menu:*)
      if (await handleMenuCallback(ctx, data, db, bot)) return;

      // 3. Шаги flow заказа + экран подтверждения
      if (isFlowCallback(data)) {
        await handleFlowCallback(bot, ctx, data, db);
        return;
      }

      // 4. Кнопки действий магазина (o:<id>:<code>)
      if (isShopActionCallback(data)) {
        await handleShopAction(bot, ctx, data, db);
        return;
      }

      // 5. Детали заказа (mo:<id>)
      if (isMyOrdersCallback(data)) {
        await handleMyOrdersCallback(ctx, data, db, bot);
        return;
      }

      // 6. Избранное (fav:*)
      if (isFavoriteCallback(data)) {
        await handleFavoriteCallback(ctx, data, db);
        return;
      }

      // 7. Панель администратора (admin:*)
      if (isAdminCallback(data)) {
        await handleAdminCallback(ctx, data, db, bot);
      }
    });
  });
}
