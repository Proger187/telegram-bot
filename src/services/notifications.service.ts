import { Telegraf, Context } from 'telegraf';
import Database from 'better-sqlite3';
import { ManagersRepository } from '../db/repositories/managers.repository';
import { createLogger } from '../utils/logger';
import { config } from '../config/env';

const log = createLogger('notifications');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ---------------------------------------------------------------------------
// 1. Notify all approved managers about a new order
// ---------------------------------------------------------------------------
export async function notifyManagers(
  bot: Telegraf<Context>,
  order: { id: number; orderNumber: string; totalAmount: number },
  storeProfile: { store_name: string | null; phone_primary: string | null },
  productSummary: string,
  db: Database.Database,
): Promise<void> {
  const managers = new ManagersRepository(db).listApproved()
    .filter((m) => !config.ADMIN_TG_ID || m.tg_id !== config.ADMIN_TG_ID);

  if (managers.length === 0) {
    log.warn('No approved managers to notify for order', order.orderNumber);
    return;
  }

  const text =
    `🛒 <b>Новый заказ ${escapeHtml(order.orderNumber)}</b>\n\n` +
    `🏪 Магазин: ${escapeHtml(storeProfile.store_name) || '—'}\n` +
    `📞 Телефон: ${escapeHtml(storeProfile.phone_primary) || '—'}\n\n` +
    `📦 Товары:\n${productSummary}\n\n` +
    `💰 Итого: <b>${order.totalAmount.toFixed(2)} сом</b>`;

  const keyboard = {
    inline_keyboard: [[
      { text: '✅ Принять',   callback_data: `oa:${order.id}:accept` },
      { text: '❌ Отклонить', callback_data: `oa:${order.id}:reject` },
    ]],
  };

  for (const m of managers) {
    try {
      await bot.telegram.sendMessage(m.tg_id, text, {
        parse_mode: 'HTML',
        reply_markup: keyboard,
      });
    } catch (err) {
      log.error(`[notify] Failed to notify manager ${m.tg_id}:`, err);
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Notify buyer with order confirmation
// ---------------------------------------------------------------------------
export async function notifyBuyer(
  bot: Telegraf<Context>,
  order: { orderId: number; orderNumber: string; totalAmount: number },
  buyerTgId: string | number,
): Promise<void> {
  const text = [
    `✅ <b>Ваш заказ оформлен!</b>`,
    '',
    `🧾 Номер заказа: <b>#${escapeHtml(order.orderNumber)}</b>`,
    `💰 Сумма: <b>${order.totalAmount.toFixed(2)} сом</b>`,
    '',
    `📦 Ожидаемые сроки доставки: 1–3 рабочих дня.`,
    `Мы уведомим вас об изменении статуса заказа.`,
  ].join('\n');

  try {
    await bot.telegram.sendMessage(String(buyerTgId), text, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '📋 Мои заказы', callback_data: 'menu:myorders' }],
        ],
      },
    });
  } catch (err) {
    log.error(`Failed to notify buyer ${buyerTgId}:`, err);
  }
}

// ---------------------------------------------------------------------------
// 3. Notify admin about a new manager application
// ---------------------------------------------------------------------------
export async function notifyAdminManagerApplication(
  bot: Telegraf<Context>,
  tgId: string,
  fullName: string | null,
  phone: string | null,
  adminTgId: string,
): Promise<void> {
  await bot.telegram.sendMessage(
    adminTgId,
    `📋 <b>Новая заявка менеджера</b>\n\n` +
    `👤 Имя: ${fullName ?? '—'}\n` +
    `📞 Телефон: ${phone ?? '—'}\n` +
    `🆔 Telegram ID: <code>${tgId}</code>`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[
          { text: '✅ Одобрить', callback_data: `admin:mgr:approve:${tgId}` },
          { text: '❌ Отклонить', callback_data: `admin:mgr:reject:${tgId}` },
        ]],
      },
    },
  );
}

// ---------------------------------------------------------------------------
// 4. Notify managers that a buyer cancelled an order
// ---------------------------------------------------------------------------
export async function notifyManagersOrderCancelled(
  bot: Telegraf<Context>,
  orderNumber: string,
  db: Database.Database,
): Promise<void> {
  const managers = new ManagersRepository(db).listApproved()
    .filter((m) => !config.ADMIN_TG_ID || m.tg_id !== config.ADMIN_TG_ID);
  for (const m of managers) {
    try {
      await bot.telegram.sendMessage(
        m.tg_id,
        `\ud83d\udeab \u0417\u0430\u043a\u0430\u0437 <b>${orderNumber}</b> \u0431\u044b\u043b \u043e\u0442\u043c\u0435\u043d\u0451\u043d \u043f\u043e\u043a\u0443\u043f\u0430\u0442\u0435\u043b\u0435\u043c.`,
        { parse_mode: 'HTML' },
      );
    } catch { /* user may have blocked the bot */ }
  }
}

// ---------------------------------------------------------------------------
// 5. Notify admin about a new shop registration
// ---------------------------------------------------------------------------
export async function notifyAdminShopApplication(
  bot: Telegraf<Context>,
  userId: number,
  tgId: string,
  draft: {
    store_name?: string;
    full_name?: string;
    phone_primary?: string;
    city?: string;
    address_1?: string;
  },
  adminTgId: string,
): Promise<void> {
  try {
    await bot.telegram.sendMessage(
      adminTgId,
      `🆕 <b>Новая заявка магазина</b>\n\n` +
      `👤 ФИО: ${draft.full_name ?? '—'}\n` +
      `🏪 Магазин: ${draft.store_name ?? '—'}\n` +
      `📞 Телефон: ${draft.phone_primary ?? '—'}\n` +
      `🏙 Город: ${draft.city ?? '—'}\n` +
      `📍 Адрес: ${draft.address_1 ?? '—'}\n` +
      `🆔 Telegram ID: <code>${tgId}</code>`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            { text: '✅ Одобрить', callback_data: `admin:shop:approve:${userId}` },
            { text: '❌ Отклонить', callback_data: `admin:shop:reject:${userId}` },
          ]],
        },
      },
    );
  } catch (err) {
    console.error('[notify] Failed to notify admin of shop application:', err);
  }
}