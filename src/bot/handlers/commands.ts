import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { UsersRepository } from '../../db/repositories/users.repository';
import { mainMenuKeyboard, isMenuCallback, parseMenuCallback } from '../keyboards/menu';
import { handleMyOrders } from './myorders';
import { isRegistered } from '../utils/auth';
import { startRegistrationFlow } from '../flows/registration.flow';
import { getShopMainKeyboard } from '../keyboards/shop-main';
import { FavoritesRepository } from '../../db/repositories/favorites.repository';
import { StoreProfilesRepository } from '../../db/repositories/store-profiles.repository';

export { handleMyOrders };

const roleSelectionKeyboard = {
  inline_keyboard: [
    [{ text: '🏪 Магазин', callback_data: 'role:shop_owner' }],
    [{ text: '🚚 Я дистрибьютор', callback_data: 'role:distributor_manager' }],
  ],
};

const distManagerKeyboard = {
  keyboard: [
    [{ text: '📦 Управление каталогом' }],
    [{ text: '📋 Мои заказы (дистрибьютор)' }],
  ],
  resize_keyboard: true,
  one_time_keyboard: false,
};

// ---------------------------------------------------------------------------
// /start
// ---------------------------------------------------------------------------
export async function handleStart(ctx: Context, db: Database.Database): Promise<void> {
  const tgFrom = ctx.from;
  if (!tgFrom) return;

  const usersRepo = new UsersRepository(db);
  const user = usersRepo.upsertFromTelegram({ id: tgFrom.id, username: tgFrom.username });
  const name = tgFrom.first_name ?? 'друг';

  // No role chosen yet → show role selection screen
  if (!user.role) {
    await ctx.reply(
      `👋 Привет, ${name}! Добро пожаловать в систему заказа товаров.\n\nПожалуйста, выберите вашу роль:`,
      { reply_markup: roleSelectionKeyboard },
    );
    return;
  }

  if (user.role === 'shop_owner') {
    if (!isRegistered(tgFrom.id, db)) {
      // Check whether registration is complete but pending/rejected approval
      const spRow = db
        .prepare(
          `SELECT sp.registration_complete, sp.approval_status
           FROM users u JOIN store_profiles sp ON sp.user_id = u.id
           WHERE u.tg_id = ? LIMIT 1`,
        )
        .get(String(tgFrom.id)) as
        | { registration_complete: number; approval_status: string }
        | undefined;

      if (spRow?.registration_complete === 1 && spRow?.approval_status === 'pending') {
        await ctx.reply(
          '⏳ <b>Ваша заявка на проверке</b>\n\nАдминистратор рассмотрит её в ближайшее время. Вы получите уведомление.',
          { parse_mode: 'HTML' },
        );
        return;
      }

      if (spRow?.registration_complete === 1 && spRow?.approval_status === 'rejected') {
        await ctx.reply(
          '❌ <b>Ваша заявка отклонена</b>\n\nК сожалению, администратор отклонил вашу регистрацию. Пожалуйста, свяжитесь с поддержкой.',
          { parse_mode: 'HTML' },
        );
        return;
      }

      // Role set but registration not complete → resume questionnaire
      await startRegistrationFlow(ctx, db);
      return;
    }
    // Fully registered → main menu with persistent reply keyboard
    const usersRepo2 = new UsersRepository(db);
    const userRow = usersRepo2.findByTgId(tgFrom.id);
    const hasFav = userRow
      ? new FavoritesRepository(db).count(userRow.id) > 0
      : false;
    const profile2 = userRow
      ? new StoreProfilesRepository(db).findByUserId(userRow.id)
      : null;
    const hasOrders = profile2
      ? ((db.prepare('SELECT COUNT(*) as cnt FROM orders WHERE store_profile_id = ? LIMIT 1').get(profile2.id) as { cnt: number }).cnt > 0)
      : false;
    await ctx.reply(
      `👋 С возвращением, ${name}! Используйте меню для оформления заказа.`,
      { reply_markup: getShopMainKeyboard(hasFav, hasOrders) },
    );
    return;
  }

  if (user.role === 'distributor_manager') {
    await ctx.reply(
      `👋 Привет, ${name}! Вы вошли как менеджер дистрибьютора.`,
      { reply_markup: distManagerKeyboard },
    );
    return;
  }

  if (user.role === 'admin') {
    await ctx.reply(`👋 Здравствуйте! Добро пожаловать в панель администратора. Используйте /admin.`);
    return;
  }

  // Fallback
  await ctx.reply(`👋 Привет, ${name}!`, { reply_markup: mainMenuKeyboard });
}

// ---------------------------------------------------------------------------
// /catalog — start the multi-level catalog order flow
// ---------------------------------------------------------------------------
export async function handleCatalog(
  ctx: Context,
  db: Database.Database,
): Promise<void> {
  const tgFrom = ctx.from;
  if (!tgFrom) return;

  const usersRepo = new UsersRepository(db);
  const user = usersRepo.findByTgId(tgFrom.id);

  // No role → prompt role selection
  if (!user?.role) {
    const roleKeyboard = {
      inline_keyboard: [
        [{ text: '🏪 Магазин', callback_data: 'role:shop_owner' }],
        [{ text: '🚚 Я дистрибьютор', callback_data: 'role:distributor_manager' }],
      ],
    };
    await ctx.reply(
      '👋 Для начала выберите вашу роль:',
      { reply_markup: roleKeyboard },
    );
    return;
  }

  // shop_owner but registration incomplete → resume questionnaire
  if (user.role === 'shop_owner' && !isRegistered(tgFrom.id, db)) {
    await startRegistrationFlow(ctx, db);
    return;
  }

  const { startOrderFlow } = await import('../flows/order.flow');
  await startOrderFlow(ctx, db);
}

// ---------------------------------------------------------------------------
// /help
// ---------------------------------------------------------------------------
export async function handleHelp(ctx: Context): Promise<void> {
  await ctx.reply(
    '📖 <b>Как сделать заказ:</b>\n\n' +
      '1️⃣ Нажмите кнопку «📦 Заказать» или используйте /catalog\n' +
      '2️⃣ Выберите дистрибьютора\n' +
      '3️⃣ Выберите категорию → подкатегорию → товар\n' +
      '4️⃣ Укажите количество — товар добавится в корзину\n' +
      '5️⃣ Перейдите в корзину и нажмите «✅ Оформить заказ»\n' +
      '6️⃣ Выберите адрес доставки и подтвердите заказ\n\n' +
      '📋 Мои заказы: кнопка «📋 Мои заказы» или /myorders\n' +
      '🔄 Начать заново: /start',
    { parse_mode: 'HTML' },
  );
}

// ---------------------------------------------------------------------------
// Обработчик callback_data с префиксом  menu:*
// ---------------------------------------------------------------------------
export async function handleMenuCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
  _bot: Telegraf<Context>,
): Promise<boolean> {
  if (!isMenuCallback(data)) return false;

  const action = parseMenuCallback(data);
  await ctx.answerCbQuery();

  if (action === 'catalog') {
    await handleCatalog(ctx, db);
    return true;
  }

  if (action === 'myorders') {
    await handleMyOrders(ctx, db);
    return true;
  }

  if (action === 'help') {
    await handleHelp(ctx);
    return true;
  }

  return false;
}
