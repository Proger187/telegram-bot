import { Telegraf, Context } from 'telegraf';
import Database from 'better-sqlite3';
import { StoreProfileEntity } from '../db/repositories/store-profiles.repository';
import { DistributorEntity } from '../db/repositories/distributors.repository';
import { CartItemWithProduct } from '../db/repositories/cart.repository';
import { config } from '../config/env';
import { createLogger } from '../utils/logger';

const log = createLogger('notifications');

// ---------------------------------------------------------------------------
// V2 order snapshot  what callers pass in for notification purposes
// ---------------------------------------------------------------------------
export type OrderV2Notification = {
  orderId: number;
  orderNumber: string;
  totalAmount: number;
  distributorId: number;
  customerComment: string | null;
  deliveryAddressId: number | null;
};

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

function formatDatetime(d: Date): string {
  return d.toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek' });
}

function buildItemLines(items: CartItemWithProduct[]): string {
  return items
    .map((item) => {
      const subtotal = (item.qty * item.unit_price).toFixed(2);
      return `   ${escapeHtml(item.product_name)} \u00d7 ${item.qty} \u00d7 ${item.unit_price} = <b>${subtotal}</b> \u0441\u043e\u043c`;
    })
    .join('\n');
}

function actionKeyboard(orderId: number) {
  return {
    inline_keyboard: [
      [
        { text: '\u2705 \u041f\u0440\u0438\u043d\u044f\u0442\u044c', callback_data: `oa:${orderId}:accept` },
        { text: '\u274c \u041e\u0442\u043a\u043b\u043e\u043d\u0438\u0442\u044c', callback_data: `oa:${orderId}:reject` },
      ],
    ],
  };
}

function logAttempt(
  db: Database.Database,
  orderId: number,
  receiverType: string,
  receiverTgId: string,
  status: 'sent' | 'failed',
): void {
  try {
    db.prepare(
      `INSERT INTO notifications_log (order_id, receiver_type, receiver_tg_id, status, sent_at)
       VALUES (?, ?, ?, ?, datetime('now'))`,
    ).run(orderId, receiverType, receiverTgId, status);
  } catch (err) {
    log.warn('Failed to write notifications_log:', err);
  }
}

// ---------------------------------------------------------------------------
// 1. Notify distributor managers + optional group admin_chat_id
// ---------------------------------------------------------------------------
export async function notifyDistributorManagers(
  bot: Telegraf<Context>,
  distributorId: number,
  order: OrderV2Notification,
  items: CartItemWithProduct[],
  storeProfile: StoreProfileEntity,
  db: Database.Database,
): Promise<void> {
  // Resolve delivery address text
  let deliveryAddress = '\u2014';
  if (order.deliveryAddressId) {
    const addrRow = db
      .prepare('SELECT address FROM store_addresses WHERE id = ? LIMIT 1')
      .get(order.deliveryAddressId) as { address: string } | undefined;
    deliveryAddress = addrRow?.address ?? '\u2014';
  }

  const distributorRow = db
    .prepare('SELECT name, admin_chat_id FROM distributors WHERE id = ? LIMIT 1')
    .get(distributorId) as { name: string; admin_chat_id: string | null } | undefined;

  const managers = db
    .prepare(
      'SELECT tg_id FROM distributor_managers WHERE distributor_id = ? AND is_active = 1',
    )
    .all(distributorId) as { tg_id: string }[];

  const recipients = new Set<string>(managers.map((m) => m.tg_id));
  if (distributorRow?.admin_chat_id) {
    recipients.add(distributorRow.admin_chat_id);
  }

  if (recipients.size === 0) {
    log.warn(`No recipients found for distributor ${distributorId}`);
    return;
  }

  const managerTgIds = new Set(managers.map((m) => m.tg_id));

  const text = [
    `\ud83d\uded2 <b>\u041d\u043e\u0432\u044b\u0439 \u0437\u0430\u043a\u0430\u0437 #${escapeHtml(order.orderNumber)}</b>`,
    `\ud83d\udcc5 ${formatDatetime(new Date())}`,
    '',
    `\ud83c\udfea \u041c\u0430\u0433\u0430\u0437\u0438\u043d: <b>${escapeHtml(storeProfile.store_name)}</b>`,
    `\ud83d\udc64 \u041a\u043e\u043d\u0442\u0430\u043a\u0442: ${escapeHtml(storeProfile.contact_full_name)}`,
    `\ud83d\udcde \u0422\u0435\u043b\u0435\u0444\u043e\u043d: ${escapeHtml(storeProfile.phone_primary)}`,
    `\ud83d\udccd \u0410\u0434\u0440\u0435\u0441: ${escapeHtml(deliveryAddress)}`,
    `\ud83d\udcac \u041a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439: ${escapeHtml(order.customerComment) || '\u2014'}`,
    '',
    `\ud83d\udce6 <b>\u041f\u043e\u0437\u0438\u0446\u0438\u0438:</b>`,
    buildItemLines(items),
    '',
    `\ud83d\udcb0 <b>\u0418\u0442\u043e\u0433\u043e: ${order.totalAmount.toFixed(2)} \u0441\u043e\u043c</b>`,
  ].join('\n');

  const keyboard = actionKeyboard(order.orderId);

  for (const chatId of recipients) {
    const receiverType = managerTgIds.has(chatId) ? 'distributor_manager' : 'admin_chat';
    try {
      await bot.telegram.sendMessage(chatId, text, {
        parse_mode: 'HTML',
        reply_markup: keyboard,
      });
      logAttempt(db, order.orderId, receiverType, chatId, 'sent');
    } catch (err) {
      log.error(`Failed to notify ${receiverType} ${chatId}:`, err);
      logAttempt(db, order.orderId, receiverType, chatId, 'failed');
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Notify service admin
// ---------------------------------------------------------------------------
export async function notifyAdmin(
  bot: Telegraf<Context>,
  order: OrderV2Notification,
  storeProfile: StoreProfileEntity,
  db: Database.Database,
): Promise<void> {
  const adminTgId = config.ADMIN_TG_ID;
  if (!adminTgId) {
    log.warn('ADMIN_TG_ID not configured  skipping admin notification.');
    return;
  }

  let deliveryAddress = '\u2014';
  if (order.deliveryAddressId) {
    const addrRow = db
      .prepare('SELECT address FROM store_addresses WHERE id = ? LIMIT 1')
      .get(order.deliveryAddressId) as { address: string } | undefined;
    deliveryAddress = addrRow?.address ?? '\u2014';
  }

  const distributorRow = db
    .prepare('SELECT name FROM distributors WHERE id = ? LIMIT 1')
    .get(order.distributorId) as { name: string } | undefined;

  const text = [
    `\ud83d\udd14 <b>\u041d\u043e\u0432\u044b\u0439 \u0437\u0430\u043a\u0430\u0437 #${escapeHtml(order.orderNumber)}</b>`,
    `\ud83d\udcc5 ${formatDatetime(new Date())}`,
    '',
    `\ud83c\udfea \u041c\u0430\u0433\u0430\u0437\u0438\u043d: <b>${escapeHtml(storeProfile.store_name)}</b>`,
    `\ud83c\udfe2 \u042e\u0440. \u043d\u0430\u0438\u043c\u0435\u043d\u043e\u0432\u0430\u043d\u0438\u0435: ${escapeHtml(storeProfile.legal_name) || '\u2014'}`,
    `\ud83e\udeb9 \u0418\u041d\u041d/\u041e\u0413\u0420\u041d: ${escapeHtml(storeProfile.tax_id) || '\u2014'}`,
    `\ud83d\udc64 \u041a\u043e\u043d\u0442\u0430\u043a\u0442: ${escapeHtml(storeProfile.contact_full_name)}`,
    `\ud83d\udcde \u0422\u0435\u043b\u0435\u0444\u043e\u043d: ${escapeHtml(storeProfile.phone_primary)}`,
    `\ud83d\udcde \u0414\u043e\u043f. \u0442\u0435\u043b\u0435\u0444\u043e\u043d: ${storeProfile.phone_secondary ? escapeHtml(storeProfile.phone_secondary) : '\u2014'}`,
    `\ud83c\udfd9 \u0413\u043e\u0440\u043e\u0434: ${escapeHtml(storeProfile.city) || '\u2014'}`,
    '',
    `\ud83d\ude9a <b>\u0414\u0438\u0441\u0442\u0440\u0438\u0431\u044c\u044e\u0442\u043e\u0440:</b> ${escapeHtml(distributorRow?.name)}`,
    `\ud83d\udccd \u0410\u0434\u0440\u0435\u0441 \u0434\u043e\u0441\u0442\u0430\u0432\u043a\u0438: ${escapeHtml(deliveryAddress)}`,
    `\ud83d\udcac \u041a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439: ${escapeHtml(order.customerComment) || '\u2014'}`,
    '',
    `\ud83d\udcb0 <b>\u0421\u0443\u043c\u043c\u0430 \u0437\u0430\u043a\u0430\u0437\u0430: ${order.totalAmount.toFixed(2)} \u0441\u043e\u043c</b>`,
  ].join('\n');

  try {
    await bot.telegram.sendMessage(adminTgId, text, { parse_mode: 'HTML' });
    logAttempt(db, order.orderId, 'admin', adminTgId, 'sent');
  } catch (err) {
    log.error('Failed to notify admin:', err);
    logAttempt(db, order.orderId, 'admin', adminTgId, 'failed');
  }
}

// ---------------------------------------------------------------------------
// 3. Notify admin of a new shop_owner registration (pending approval)
// ---------------------------------------------------------------------------
export async function notifyAdminNewRegistration(
  bot: Telegraf<Context>,
  tgId: number,
  draft: {
    full_name?: string;
    phone_primary?: string;
    phone_secondary?: string;
    store_name?: string;
    store_type?: string;
    city?: string;
    address_1?: string;
    delivery_time?: string;
    delivery_comment?: string;
  },
  db: Database.Database,
): Promise<void> {
  const adminTgId = config.ADMIN_TG_ID;
  if (!adminTgId) {
    log.warn('ADMIN_TG_ID not configured — skipping registration notification.');
    return;
  }

  const userRow = db
    .prepare('SELECT id FROM users WHERE tg_id = ? LIMIT 1')
    .get(String(tgId)) as { id: number } | undefined;
  if (!userRow) return;

  const text = [
    `🆕 <b>Новая регистрация (магазин)</b>`,
    `📅 ${formatDatetime(new Date())}`,
    ``,
    `👤 ФИО: ${escapeHtml(draft.full_name)}`,
    `📞 Телефон: ${escapeHtml(draft.phone_primary)}`,
    `📞 Доп. телефон: ${draft.phone_secondary ? escapeHtml(draft.phone_secondary) : '—'}`,
    `🏪 Магазин: ${escapeHtml(draft.store_name)}`,
    `🏬 Тип: ${escapeHtml(draft.store_type)}`,
    `🏙 Город: ${escapeHtml(draft.city)}`,
    `📍 Адрес: ${escapeHtml(draft.address_1)}`,
    `⏰ Время доставки: ${escapeHtml(draft.delivery_time)}`,
    `💬 Комментарий: ${draft.delivery_comment ? escapeHtml(draft.delivery_comment) : '—'}`,
    `🔗 Telegram ID: ${tgId}`,
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        { text: '✅ Одобрить', callback_data: `admin:approve:shop:${userRow.id}` },
        { text: '❌ Отклонить', callback_data: `admin:reject:shop:${userRow.id}` },
      ],
    ],
  };

  try {
    await bot.telegram.sendMessage(adminTgId, text, {
      parse_mode: 'HTML',
      reply_markup: keyboard,
    });
  } catch (err) {
    log.error('Failed to notify admin of new shop registration:', err);
  }
}

// ---------------------------------------------------------------------------
// 4. Notify admin of a new distributor_manager application (pending approval)
// ---------------------------------------------------------------------------
export async function notifyAdminDistributorApplication(
  bot: Telegraf<Context>,
  tgId: number,
  draft: {
    full_name?: string;
    company?: string;
    phone?: string;
  },
  db: Database.Database,
): Promise<void> {
  const adminTgId = config.ADMIN_TG_ID;
  if (!adminTgId) {
    log.warn('ADMIN_TG_ID not configured — skipping distributor application notification.');
    return;
  }

  const text = [
    `🆕 <b>Заявка дистрибьютора</b>`,
    `📅 ${formatDatetime(new Date())}`,
    ``,
    `👤 ФИО: ${escapeHtml(draft.full_name)}`,
    `🏢 Компания: ${draft.company ? escapeHtml(draft.company) : '—'}`,
    `📞 Телефон: ${escapeHtml(draft.phone)}`,
    `🔗 Telegram ID: ${tgId}`,
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        { text: '✅ Одобрить', callback_data: `admin:approve:dist:${tgId}` },
        { text: '❌ Отклонить', callback_data: `admin:reject:dist:${tgId}` },
      ],
    ],
  };

  try {
    await bot.telegram.sendMessage(adminTgId, text, {
      parse_mode: 'HTML',
      reply_markup: keyboard,
    });
  } catch (err) {
    log.error('Failed to notify admin of distributor application:', err);
  }
}

// ---------------------------------------------------------------------------
// 5. Notify admin of a new product added by a distributor manager
// ---------------------------------------------------------------------------
export async function notifyAdminNewProduct(
  bot: Telegraf<Context>,
  product: { id: number; name: string; price: number },
  distributorName: string,
  db: Database.Database,
): Promise<void> {
  const adminTgId = config.ADMIN_TG_ID;
  if (!adminTgId) {
    log.warn('ADMIN_TG_ID not configured — skipping new product notification.');
    return;
  }

  const text = [
    `🆕 <b>Новый товар на проверке</b>`,
    `📅 ${formatDatetime(new Date())}`,
    ``,
    `📦 Название: <b>${escapeHtml(product.name)}</b>`,
    `💰 Цена: ${product.price.toFixed(2)} сом`,
    `🏢 Дистрибьютор: ${escapeHtml(distributorName)}`,
    `🆔 ID товара: ${product.id}`,
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        { text: '✅ Опубликовать', callback_data: `admin:pub:prod:${product.id}` },
        { text: '❌ Отклонить', callback_data: `admin:rej:prod:${product.id}` },
      ],
    ],
  };

  try {
    await bot.telegram.sendMessage(adminTgId, text, {
      parse_mode: 'HTML',
      reply_markup: keyboard,
    });
  } catch (err) {
    log.error('Failed to notify admin of new product:', err);
  }
}