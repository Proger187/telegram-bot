import fs from 'node:fs';
import path from 'node:path';
import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { isAdmin } from '../middlewares/admin.guard.js';
import { ManagersRepository, Manager } from '../../db/repositories/managers.repository.js';
import { config } from '../../config/env.js';

// ---------------------------------------------------------------------------
// Callback prefix
// ---------------------------------------------------------------------------
const CB = 'admin';

export function isAdminCallback(data: string): boolean {
  return data.startsWith(`${CB}:`);
}

// ---------------------------------------------------------------------------
// Admin menu
// ---------------------------------------------------------------------------
const adminMenuKeyboard = {
  inline_keyboard: [
    [{ text: '📋 Заказы',        callback_data: 'admin:orders' }],
    [{ text: '👥 Менеджеры',     callback_data: 'admin:managers' }],
    [{ text: '🛍 Магазины',      callback_data: 'admin:shops' }],
    [{ text: '📦 Каталог',       callback_data: 'admin:catalog' }],
    [{ text: '📊 Экспорт Excel', callback_data: 'admin:export' }],
  ],
};

export async function handleAdminCommand(ctx: Context, db: Database.Database): Promise<void> {
  if (!isAdmin(ctx)) {
    await ctx.reply('\u26D4 \u0414\u043E\u0441\u0442\u0443\u043F \u0437\u0430\u043F\u0440\u0435\u0449\u0451\u043D.');
    return;
  }
  void db;
  await ctx.reply('\uD83D\uDD27 <b>\u041F\u0430\u043D\u0435\u043B\u044C \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430</b>\n\n\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0440\u0430\u0437\u0434\u0435\u043B:', {
    parse_mode: 'HTML',
    reply_markup: adminMenuKeyboard,
  });
}

// ---------------------------------------------------------------------------
// admin:orders
// ---------------------------------------------------------------------------
type OrderRow = {
  id: number;
  order_number: string;
  status: string;
  total_amount: number;
  created_at: string;
  store_name: string | null;
};

type OrderItemRow = {
  product_name: string;
  qty: number;
  unit_price: number;
  total_price: number;
};

const STATUS_LABELS: Record<string, string> = {
  new: '\u041D\u043E\u0432\u044B\u0439',
  accepted: '\u041F\u0440\u0438\u043D\u044F\u0442',
  rejected: '\u041E\u0442\u043A\u043B\u043E\u043D\u0451\u043D',
  in_delivery: '\u0412 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0435',
  completed: '\u0417\u0430\u0432\u0435\u0440\u0448\u0451\u043D',
  cancelled: '\u041E\u0442\u043C\u0435\u043D\u0451\u043D',
};

async function showOrders(
  ctx: Context,
  db: Database.Database,
  filter: string,
): Promise<void> {
  await ctx.answerCbQuery();

  const where = filter === 'all' ? '' : 'WHERE o.status = ?';

  const rows = db
    .prepare(
      `SELECT o.id, o.order_number, o.status, o.total_amount, o.created_at,
              sp.store_name
       FROM orders o
       LEFT JOIN store_profiles sp ON sp.id = o.store_profile_id
       ${where}
       ORDER BY o.created_at DESC LIMIT 20`,
    )
    .all(...(filter === 'all' ? [] : [filter])) as OrderRow[];

  const filterBar = [
    { text: '\u041D\u043E\u0432\u044B\u0435', callback_data: 'admin:orders:new' },
    { text: '\u041F\u0440\u0438\u043D\u044F\u0442\u044B\u0435', callback_data: 'admin:orders:accepted' },
    { text: '\u041E\u0442\u043A\u043B\u043E\u043D\u0451\u043D\u043D\u044B\u0435', callback_data: 'admin:orders:rejected' },
    { text: '\u0412\u0441\u0435', callback_data: 'admin:orders:all' },
  ];

  if (rows.length === 0) {
    await ctx.reply('\uD83D\uDCCB \u0417\u0430\u043A\u0430\u0437\u043E\u0432 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.', {
      reply_markup: { inline_keyboard: [filterBar] },
    });
    return;
  }

  const orderButtons = rows.map((r) => [
    {
      text: `#${r.order_number} \u00B7 ${STATUS_LABELS[r.status] ?? r.status} \u00B7 ${r.total_amount.toFixed(0)} \u0441\u043E\u043C`,
      callback_data: `admin:order:${r.id}`,
    },
  ]);

  await ctx.reply(`\uD83D\uDCCB <b>\u0417\u0430\u043A\u0430\u0437\u044B</b> (${filter === 'all' ? '\u0432\u0441\u0435' : STATUS_LABELS[filter] ?? filter})`, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [...orderButtons, filterBar] },
  });
}

// ---------------------------------------------------------------------------
// admin:order:<id>
// ---------------------------------------------------------------------------
async function showOrderDetail(
  ctx: Context,
  db: Database.Database,
  orderId: number,
): Promise<void> {
  await ctx.answerCbQuery();

  const order = db
    .prepare(
      `SELECT o.id, o.order_number, o.status, o.total_amount, o.created_at,
              o.customer_comment,
              sp.store_name, sp.contact_full_name, sp.phone_primary,
              sa.address AS delivery_address
       FROM orders o
       LEFT JOIN store_profiles sp ON sp.id = o.store_profile_id
       LEFT JOIN store_addresses sa ON sa.id = o.address_id
       WHERE o.id = ?`,
    )
    .get(orderId) as (OrderRow & {
    contact_full_name: string | null;
    phone_primary: string | null;
    delivery_address: string | null;
    customer_comment: string | null;
  }) | undefined;

  if (!order) {
    await ctx.reply('\u274C \u0417\u0430\u043A\u0430\u0437 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.');
    return;
  }

  const items = db
    .prepare(
      `SELECT p.name AS product_name, oi.qty, oi.unit_price, oi.total_price
       FROM order_items oi JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ?`,
    )
    .all(orderId) as OrderItemRow[];

  const itemLines = items
    .map((it) => `  \u2022 ${it.product_name} \u00D7 ${it.qty} \u00D7 ${it.unit_price.toFixed(2)} = ${it.total_price.toFixed(2)} \u0441\u043E\u043C`)
    .join('\n');

  const text =
    `\uD83D\uDCCB <b>\u0417\u0430\u043A\u0430\u0437 #${order.order_number}</b>\n` +
    `\u0421\u0442\u0430\u0442\u0443\u0441: ${STATUS_LABELS[order.status] ?? order.status}\n` +
    `\uD83C\uDFEA \u041C\u0430\u0433\u0430\u0437\u0438\u043D: ${order.store_name ?? '\u2014'}\n` +
    `\uD83D\uDC64 \u041A\u043E\u043D\u0442\u0430\u043A\u0442: ${order.contact_full_name ?? '\u2014'}\n` +
    `\uD83D\uDCDE \u0422\u0435\u043B\u0435\u0444\u043E\u043D: ${order.phone_primary ?? '\u2014'}\n` +
    `\uD83D\uDCCD \u0410\u0434\u0440\u0435\u0441: ${order.delivery_address ?? '\u2014'}\n` +
    `\uD83D\uDCAC \u041A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439: ${order.customer_comment ?? '\u2014'}\n\n` +
    `<b>\u041F\u043E\u0437\u0438\u0446\u0438\u0438:</b>\n${itemLines || '  (\u043D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445)'}\n\n` +
    `\uD83D\uDCB0 \u0418\u0442\u043E\u0433\u043E: <b>${order.total_amount.toFixed(2)} \u0441\u043E\u043C</b>\n` +
    `\uD83D\uDCC5 ${order.created_at}`;

  await ctx.reply(text, {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: '\u25C4 \u041A \u0441\u043F\u0438\u0441\u043A\u0443 \u0437\u0430\u043A\u0430\u0437\u043E\u0432', callback_data: 'admin:orders:all' }]],
    },
  });
}

// ---------------------------------------------------------------------------
// admin:shops
// ---------------------------------------------------------------------------
type ShopRow = {
  user_id: number;
  store_name: string | null;
  contact_full_name: string | null;
  phone_primary: string | null;
  city: string | null;
  approval_status: string;
  tg_id: string;
};

async function showShops(ctx: Context, db: Database.Database): Promise<void> {
  await ctx.answerCbQuery();

  const pending = db
    .prepare(
      `SELECT sp.user_id, sp.store_name, sp.contact_full_name, sp.phone_primary,
              sp.city, sp.approval_status, u.tg_id
       FROM store_profiles sp JOIN users u ON u.id = sp.user_id
       WHERE sp.approval_status = 'pending'
       ORDER BY sp.created_at`,
    )
    .all() as ShopRow[];

  const approved = db
    .prepare(
      `SELECT sp.user_id, sp.store_name, sp.contact_full_name, sp.phone_primary,
              sp.city, sp.approval_status, u.tg_id
       FROM store_profiles sp JOIN users u ON u.id = sp.user_id
       WHERE sp.approval_status = 'approved'
       ORDER BY sp.created_at DESC LIMIT 20`,
    )
    .all() as ShopRow[];

  if (pending.length === 0 && approved.length === 0) {
    await ctx.reply('🛍 Магазинов пока нет.', {
      reply_markup: { inline_keyboard: [[{ text: '◄ Назад', callback_data: 'admin:menu' }]] },
    });
    return;
  }

  const pendingButtons = pending.map((s) => [
    { text: `✅ ${s.store_name ?? s.tg_id}`, callback_data: `admin:shop:approve:${s.user_id}` },
    { text: '❌', callback_data: `admin:shop:reject:${s.user_id}` },
  ]);

  const pendingLines = pending.length > 0
    ? '🟡 <b>Ожидают одобрения:</b>\n' +
      pending.map((s) =>
        `  • <b>${s.store_name ?? '—'}</b> | 📞 ${s.phone_primary ?? '—'} | 🏙 ${s.city ?? '—'}`,
      ).join('\n')
    : '🟡 Нет заявок на рассмотрении.';

  const approvedLines = approved.length > 0
    ? '\n\n✅ <b>Зарегистрированные:</b>\n' +
      approved.map((s) =>
        `  • <b>${s.store_name ?? '—'}</b> | 📞 ${s.phone_primary ?? '—'} | 🏙 ${s.city ?? '—'}`,
      ).join('\n')
    : '';

  await ctx.reply(
    `🛍 <b>Магазины</b>\n\n${pendingLines}${approvedLines}`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...pendingButtons,
          [{ text: '◄ Назад', callback_data: 'admin:menu' }],
        ],
      },
    },
  );
}

// ---------------------------------------------------------------------------
// admin:managers
// ---------------------------------------------------------------------------
const STATUS_LABEL_MGR: Record<string, string> = {
  pending:  '⏳ На рассмотрении',
  approved: '✅ Одобрен',
  rejected: '❌ Отклонён',
};

async function showManagers(ctx: Context, db: Database.Database): Promise<void> {
  await ctx.answerCbQuery();

  const pending  = new ManagersRepository(db).listPending();
  const allMgrs  = db
    .prepare("SELECT * FROM managers ORDER BY created_at DESC LIMIT 30")
    .all() as Manager[];

  if (allMgrs.length === 0) {
    await ctx.reply('👤 Менеджеров пока нет.');
    return;
  }

  const lines = allMgrs.map(
    (m, i) =>
      `${i + 1}. <b>${m.full_name ?? '—'}</b>\n` +
      `   📞 ${m.phone ?? '—'} | 🆔 <code>${m.tg_id}</code>\n` +
      `   ${STATUS_LABEL_MGR[m.status] ?? m.status}`,
  );

  const approveButtons = pending.map((m) => [
    { text: `✅ ${m.full_name ?? m.tg_id}`, callback_data: `admin:mgr:approve:${m.tg_id}` },
    { text: '❌', callback_data: `admin:mgr:reject:${m.tg_id}` },
  ]);

  await ctx.reply(
    `👤 <b>Менеджеры</b>\n\n${lines.join('\n\n')}`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...approveButtons,
          [{ text: '◄ Назад', callback_data: 'admin:menu' }],
        ],
      },
    },
  );
}

// ---------------------------------------------------------------------------
// No active FSMs
// ---------------------------------------------------------------------------
export function isAdminFsmActive(_tgId: number): boolean {
  return false;
}

export async function handleAdminText(
  _ctx: Context,
  _tgId: number,
  _text: string,
  _db: Database.Database,
): Promise<boolean> {
  return false;
}

// ---------------------------------------------------------------------------
// Main callback router for admin:* callbacks
// ---------------------------------------------------------------------------
export async function handleAdminCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
  bot: Telegraf,
): Promise<void> {
  if (!isAdmin(ctx)) {
    await ctx.answerCbQuery('⛔ Доступ запрещён.');
    return;
  }

  if (data === 'admin:menu') {
    await ctx.answerCbQuery();
    await ctx.reply('🔧 <b>Панель администратора</b>\n\nВыберите раздел:', {
      parse_mode: 'HTML',
      reply_markup: adminMenuKeyboard,
    });
    return;
  }

  if (data === 'admin:catalog' || data === 'admin:catalog:add') {
    await ctx.answerCbQuery();

    if (data === 'admin:catalog:add') {
      await ctx.reply('🔧 Добавление категорий — в разработке.');
      return;
    }

    type CatCount = { id: number; name: string; product_count: number };
    const cats = db.prepare(
      `SELECT c.id, c.name, COUNT(p.id) AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
       WHERE c.is_active = 1
       GROUP BY c.id
       ORDER BY c.sort_order, c.name`,
    ).all() as CatCount[];

    if (cats.length === 0) {
      await ctx.reply('📦 Каталог пуст.', {
        reply_markup: { inline_keyboard: [
          [{ text: '➕ Добавить категорию', callback_data: 'admin:catalog:add' }],
          [{ text: '◄ Назад', callback_data: 'admin:menu' }],
        ]},
      });
      return;
    }

    const lines = cats.map((c) => `  • <b>${c.name}</b> — ${c.product_count} товаров`).join('\n');
    await ctx.reply(`📦 <b>Каталог</b>\n\n${lines}`, {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [
        [{ text: '➕ Добавить категорию', callback_data: 'admin:catalog:add' }],
        [{ text: '◄ Назад', callback_data: 'admin:menu' }],
      ]},
    });
    return;
  }

  if (data === 'admin:export') {
    await ctx.answerCbQuery();
    const filePath = path.resolve(process.cwd(), 'data', 'orders.xlsx');
    if (!fs.existsSync(filePath)) {
      await ctx.reply('📭 Файл экспорта пока пуст — заказов ещё не было.');
      return;
    }
    await ctx.replyWithDocument({ source: filePath, filename: 'orders.xlsx' });
    return;
  }

  if (data === 'admin:orders' || data.startsWith('admin:orders:')) {
    const filter = data.startsWith('admin:orders:') ? data.slice('admin:orders:'.length) : 'all';
    await showOrders(ctx, db, filter);
    return;
  }

  if (data.startsWith('admin:order:')) {
    const orderId = parseInt(data.slice('admin:order:'.length), 10);
    if (!isNaN(orderId)) await showOrderDetail(ctx, db, orderId);
    return;
  }

  if (data === 'admin:managers') {
    await showManagers(ctx, db);
    return;
  }

  if (data === 'admin:shops') {
    await showShops(ctx, db);
    return;
  }

  // admin:mgr:approve:<tgId>
  if (data.startsWith('admin:mgr:approve:')) {
    await ctx.answerCbQuery();
    const targetTgId = data.slice('admin:mgr:approve:'.length);
    new ManagersRepository(db).setStatus(targetTgId, 'approved');
    db.prepare("UPDATE users SET role = 'manager' WHERE tg_id = ?").run(targetTgId);
    try {
      await bot.telegram.sendMessage(
        targetTgId,
        '✅ <b>Ваша заявка одобрена!</b>\n\nТеперь вы будете получать уведомления о новых заказах.\n\nНажмите /start для начала работы.',
        { parse_mode: 'HTML' },
      );
    } catch { /* user may have blocked the bot */ }
    await ctx.editMessageText(`✅ Менеджер ${targetTgId} одобрен.`);
    return;
  }

  // admin:mgr:reject:<tgId>
  if (data.startsWith('admin:mgr:reject:')) {
    await ctx.answerCbQuery();
    const targetTgId = data.slice('admin:mgr:reject:'.length);
    new ManagersRepository(db).setStatus(targetTgId, 'rejected');
    try {
      await bot.telegram.sendMessage(
        targetTgId,
        '❌ Ваша заявка отклонена.\n\nОбратитесь в поддержку если считаете это ошибкой.',
        { parse_mode: 'HTML' },
      );
    } catch { /* user may have blocked the bot */ }
    await ctx.editMessageText(`❌ Менеджер ${targetTgId} отклонён.`);
    return;
  }

  // admin:shop:approve:<userId>
  if (data.startsWith('admin:shop:approve:')) {
    await ctx.answerCbQuery();
    const userId = parseInt(data.slice('admin:shop:approve:'.length), 10);
    db.prepare(
      "UPDATE store_profiles SET registration_complete=1, approval_status='approved', updated_at=datetime('now') WHERE user_id=?",
    ).run(userId);
    const user = db.prepare('SELECT tg_id FROM users WHERE id = ?').get(userId) as { tg_id: string } | undefined;
    if (user) {
      try {
        await bot.telegram.sendMessage(
          user.tg_id,
          '✅ <b>Ваш магазин одобрен!</b>\n\nНажмите /start для начала работы.',
          { parse_mode: 'HTML' },
        );
      } catch { /* user may have blocked the bot */ }
    }
    await ctx.editMessageText(`✅ Магазин (user_id=${userId}) одобрен.`);
    return;
  }

  // admin:shop:reject:<userId>
  if (data.startsWith('admin:shop:reject:')) {
    await ctx.answerCbQuery();
    const userId = parseInt(data.slice('admin:shop:reject:'.length), 10);
    db.prepare(
      "UPDATE store_profiles SET approval_status='rejected', updated_at=datetime('now') WHERE user_id=?",
    ).run(userId);
    const user = db.prepare('SELECT tg_id FROM users WHERE id = ?').get(userId) as { tg_id: string } | undefined;
    if (user) {
      try {
        await bot.telegram.sendMessage(
          user.tg_id,
          `❌ Ваша заявка отклонена.\n\nОбратитесь в поддержку: ${config.SUPPORT_CONTACT ?? '@support'}`,
          { parse_mode: 'HTML' },
        );
      } catch { /* user may have blocked the bot */ }
    }
    await ctx.editMessageText(`❌ Магазин (user_id=${userId}) отклонён.`);
    return;
  }

  await ctx.answerCbQuery();
}

