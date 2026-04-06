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
import { handleMyOrdersCallback, isMyOrdersCallback, handleRepeatLastOrder } from './myorders';
import { isRoleCallback, handleRoleCallback, isDistAppFsmActive, handleDistAppText, isDistAppCallback, handleDistAppCallback, cancelDistAppFsm } from './role.handler';
import {
  isRegistrationCallback,
  handleRegistrationCallback,
  handleRegistrationText,
} from '../flows/registration.flow';
import { clearRegDraft } from '../flows/registration-draft';
import {
  isProfileCallback,
  handleProfileCallback,
  handleProfileText,
  isAddAddrActive,
  handleMyProfile,
} from './profile.handler';
import { isCartCallback, handleCartCallback } from './cart.handler';
import { isCheckoutCallback, handleCheckoutCallback, clearCheckoutDraft } from './checkout.callbacks';
import { isFavoriteCallback, handleFavoriteCallback, handleFavorites } from './favorites.handler';
import {
  isAdminCallback,
  isAdminFsmActive,
  isBillingInputActive,
  handleAdminCallback,
  handleAdminCommand,
  handleAdminText,
} from './admin.handler';
import {
  isDistCatalogCallback,
  handleDistCatalog,
  handleDistCatalogCallback,
  handleAddProductText,
  handleAddProductPhoto,
  isAddProductFsmActive,
} from './dist-catalog.handler';
import { cancelAddAddrFsm } from './profile.handler';
import { addProductDrafts } from '../flows/add-product-draft';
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

  // /cancel — clears all active FSMs and restarts
  bot.command('cancel', async (ctx) => {
    const tgId = ctx.from.id;
    clearRegDraft(tgId);
    cancelDistAppFsm(tgId);
    clearCheckoutDraft(tgId);
    cancelAddAddrFsm(tgId);
    addProductDrafts.delete(tgId);
    await ctx.reply('❌ Действие отменено. Нажмите /start чтобы начать заново.');
  });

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

    // Universal cancel — any FSM or plain text
    if (text.toLowerCase() === 'отмена' || text === '❌ Отмена') {
      clearRegDraft(tgIdText);
      cancelDistAppFsm(tgIdText);
      clearCheckoutDraft(tgIdText);
      cancelAddAddrFsm(tgIdText);
      addProductDrafts.delete(tgIdText);
      await ctx.reply('❌ Действие отменено. Нажмите /start чтобы начать заново.');
      return;
    }
    if (isAdminFsmActive(tgIdText) || isBillingInputActive(tgIdText)) {
      if (await handleAdminText(ctx, tgIdText, text, db)) return;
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
    if (text === '📦 Управление каталогом') {
      await safeHandle(ctx, 'distcatalog', () => handleDistCatalog(ctx, db));
      return;
    }
    if (text === '📋 Мои заказы') {
      await safeHandle(ctx, 'myorders', () => handleMyOrders(ctx, db));
      return;
    }
    if (text === '🔁 Повторить последний заказ') {
      await safeHandle(ctx, 'repeat_last', () => handleRepeatLastOrder(ctx, db));
      return;
    }
    if (text === '👤 Мои данные') {
      await safeHandle(ctx, 'profile', () => handleMyProfile(ctx, db));
      return;
    }
    if (text === '❓ Поддержка') {
      const contacts = [config.SUPPORT_CONTACT, config.SUPPORT_CONTACT_2]
        .filter(Boolean)
        .join('\n');
      await ctx.reply(
        `🆘 <b>Поддержка</b>\n\nПо всем вопросам обращайтесь:\n${contacts || '@support'}`,
        { parse_mode: 'HTML' },
      );
      return;
    }
    if (isAddProductFsmActive(ctx.from.id)) {
      if (await handleAddProductText(ctx, ctx.from.id, text, db)) return;
    }
    if (isAddAddrActive(ctx.from.id)) {
      if (await handleProfileText(ctx, ctx.from.id, text, db)) return;
    }
    if (isDistAppFsmActive(ctx.from.id)) {
      if (await handleDistAppText(ctx, ctx.from.id, text, db, bot)) return;
    }
    if (await handleRegistrationText(ctx, ctx.from.id, text, db, bot)) return;
    await safeHandle(ctx, 'text', () => handleFlowText(bot, ctx, text, db));
  });

  // Photo messages — for add-product FSM
  bot.on('photo', async (ctx) => {
    if (!ctx.from) return;
    if (isAddProductFsmActive(ctx.from.id)) {
      await safeHandle(ctx, 'photo', () => handleAddProductPhoto(ctx, db, bot));
    }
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

      // 0a. Анкета дистрибьютора (dist_app:*)
      if (isDistAppCallback(data)) {
        await handleDistAppCallback(ctx, data, db, bot);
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
        await handleMyOrdersCallback(ctx, data, db);
        return;
      }

      // 6. Избранное (fav:*)
      if (isFavoriteCallback(data)) {
        await handleFavoriteCallback(ctx, data, db);
        return;
      }

      // 7. Панель администратора (admin:*)
      if (isAdminCallback(data)) {
        await handleAdminCallback(bot, ctx, data, db);
        return;
      }

      // 8. Каталог дистрибьютора (dist:cat:* and ap:*)
      if (isDistCatalogCallback(data)) {
        await handleDistCatalogCallback(ctx, data, db, bot);
      }
    });
  });
}
