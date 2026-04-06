import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { isAdmin } from '../middlewares/admin.guard';
import { DistributorsRepository, DistributorEntity } from '../../db/repositories/distributors.repository';
import { buildDistributorExcel } from '../../services/excel-export.service';
import { createLogger } from '../../utils/logger';

const log = createLogger('admin');

// ---------------------------------------------------------------------------
// Callback prefix
// ---------------------------------------------------------------------------
const CB = 'admin';

export function isAdminCallback(data: string): boolean {
  return data.startsWith(`${CB}:`);
}

// ---------------------------------------------------------------------------
// Mini-FSM for "Add distributor" flow
// ---------------------------------------------------------------------------
type AddDistributorStep = 'name' | 'commission' | 'chat_id';

type AddDistributorDraft = {
  step: AddDistributorStep;
  name?: string;
  commission?: number;
};

const addDistributorDrafts = new Map<number, AddDistributorDraft>();

export function isAdminFsmActive(tgId: number): boolean {
  return addDistributorDrafts.has(tgId);
}

// ---------------------------------------------------------------------------
// Mini-FSM for "Billing period" input
// ---------------------------------------------------------------------------
const billingDrafts = new Set<number>(); // tgIds waiting for YYYY-MM input

export function isBillingInputActive(tgId: number): boolean {
  return billingDrafts.has(tgId);
}

// ---------------------------------------------------------------------------
// Admin menu
// ---------------------------------------------------------------------------
const adminMenuKeyboard = {
  inline_keyboard: [
    [
      { text: '🏢 Дистрибьюторы', callback_data: 'admin:distributors' },
      { text: '➕ Новый дистрибьютор', callback_data: 'admin:dist:add' },
    ],
    [
      { text: '� Менеджеры', callback_data: 'admin:managers' },
      { text: '📋 Заказы', callback_data: 'admin:orders' },
    ],
    [
      { text: '📦 Каталог', callback_data: 'admin:catalog' },
      { text: '👥 Клиенты', callback_data: 'admin:clients' },
    ],
    [
      { text: '💰 Биллинг', callback_data: 'admin:billing' },
      { text: '📊 Экспорт', callback_data: 'admin:export' },
    ],
  ],
};

export async function handleAdminCommand(ctx: Context, db: Database.Database): Promise<void> {
  if (!isAdmin(ctx)) {
    await ctx.reply('⛔ Доступ запрещён.');
    return;
  }
  await ctx.reply('🔧 <b>Панель администратора</b>\n\nВыберите раздел:', {
    parse_mode: 'HTML',
    reply_markup: adminMenuKeyboard,
  });
}

// ---------------------------------------------------------------------------
// admin:distributors
// ---------------------------------------------------------------------------
async function showManagers(ctx: Context, db: Database.Database): Promise<void> {
  await ctx.answerCbQuery();

  // Users with distributor_manager role
  const managers = db.prepare(`
    SELECT u.id, u.tg_id, u.username, u.full_name,
           dm.distributor_id, d.name AS distributor_name, dm.is_active
    FROM users u
    LEFT JOIN distributor_managers dm ON dm.tg_id = u.tg_id
    LEFT JOIN distributors d ON d.id = dm.distributor_id
    WHERE u.role = 'distributor_manager'
    ORDER BY u.id DESC LIMIT 30
  `).all() as {
    id: number; tg_id: string; username: string | null; full_name: string | null;
    distributor_id: number | null; distributor_name: string | null; is_active: number | null;
  }[];

  if (managers.length === 0) {
    await ctx.reply('👤 Менеджеров дистрибьюторов нет.', {
      reply_markup: { inline_keyboard: [[{ text: '← Назад', callback_data: 'admin:back' }]] }
    });
    return;
  }

  const lines = managers.map((m) => {
    const name = m.full_name ?? m.username ?? `tg:${m.tg_id}`;
    const dist = m.distributor_name ? `→ ${m.distributor_name}` : '⚠️ Не привязан';
    return `${name} ${dist}`;
  });

  const buttons = managers.map((m) => [{
    text: `🔗 ${m.full_name ?? m.username ?? m.tg_id} — ${m.distributor_name ?? 'Не привязан'}`,
    callback_data: `admin:link:mgr:${m.tg_id}`,
  }]);

  await ctx.reply(`👤 <b>Менеджеры дистрибьюторов</b>\n\n${lines.join('\n')}`, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: buttons },
  });
}

async function showLinkDistributorPicker(
  ctx: Context,
  mgrTgId: string,
  db: Database.Database,
): Promise<void> {
  await ctx.answerCbQuery();
  const distributors = db
    .prepare('SELECT id, name FROM distributors WHERE is_active = 1 ORDER BY name')
    .all() as { id: number; name: string }[];
  if (distributors.length === 0) {
    await ctx.reply('⚠️ Нет активных дистрибьюторов. Сначала добавьте дистрибьютора.');
    return;
  }
  await ctx.reply(`🏢 Выберите дистрибьютора для менеджера (ID: ${mgrTgId}):`, {
    reply_markup: {
      inline_keyboard: distributors.map((d) => [{
        text: d.name,
        callback_data: `admin:link:set:${mgrTgId}:${d.id}`,
      }]),
    },
  });
}

// ---------------------------------------------------------------------------
// admin:distributors
// ---------------------------------------------------------------------------
async function showDistributors(ctx: Context, db: Database.Database): Promise<void> {
  await ctx.answerCbQuery();
  const repo = new DistributorsRepository(db);
  const all = (db.prepare(
    'SELECT id, name, description, commission_percent, is_active, admin_chat_id, created_at, updated_at FROM distributors ORDER BY name',
  ).all() as DistributorEntity[]);

  if (all.length === 0) {
    await ctx.reply('Дистрибьюторов нет.', {
      reply_markup: {
        inline_keyboard: [[{ text: '➕ Добавить', callback_data: 'admin:dist:add' }]],
      },
    });
    return;
  }

  const lines = all.map(
    (d) =>
      `${d.is_active ? '🟢' : '🔴'} <b>${d.name}</b> — ${d.commission_percent}% комиссия`,
  );
  const keyboard = {
    inline_keyboard: [
      ...all.map((d) => [
        { text: `✏️ ${d.name}`, callback_data: `admin:dist:edit:${d.id}` },
        {
          text: d.is_active ? '🔴 Деактивировать' : '🟢 Активировать',
          callback_data: `admin:dist:toggle:${d.id}`,
        },
      ]),
      [{ text: '➕ Добавить', callback_data: 'admin:dist:add' }],
    ],
  };

  await ctx.reply(`🏢 <b>Дистрибьюторы</b>\n\n${lines.join('\n')}`, {
    parse_mode: 'HTML',
    reply_markup: keyboard,
  });
}

// ---------------------------------------------------------------------------
// admin:orders  (with optional status filter)
// ---------------------------------------------------------------------------
type OrderRow = {
  id: number;
  order_number: string;
  status: string;
  total_amount: number;
  created_at: string;
  distributor_name: string;
  store_name: string | null;
};

const STATUS_LABELS: Record<string, string> = {
  new: 'Новый',
  transmitted: 'В обработке',
  accepted: 'Принят',
  rejected: 'Отклонён',
  in_delivery: 'В доставке',
  completed: 'Завершён',
  cancelled: 'Отменён',
};

async function showOrders(
  ctx: Context,
  db: Database.Database,
  filter: string,
): Promise<void> {
  await ctx.answerCbQuery();

  const where =
    filter === 'all' ? '' : 'WHERE o.status = ?';

  const rows = db
    .prepare(
      `SELECT o.id, o.order_number, o.status, o.total_amount, o.created_at,
              d.name AS distributor_name, sp.store_name
       FROM orders o
       JOIN distributors d ON d.id = o.distributor_id
       LEFT JOIN store_profiles sp ON sp.id = o.store_profile_id
       ${where}
       ORDER BY o.created_at DESC LIMIT 20`,
    )
    .all(...(filter === 'all' ? [] : [filter])) as OrderRow[];

  const filterBar = [
    { text: 'Новые', callback_data: 'admin:orders:new' },
    { text: 'Переданы', callback_data: 'admin:orders:transmitted' },
    { text: 'Принятые', callback_data: 'admin:orders:accepted' },
    { text: 'Отклонённые', callback_data: 'admin:orders:rejected' },
    { text: 'Все', callback_data: 'admin:orders:all' },
  ];

  if (rows.length === 0) {
    await ctx.reply('📋 Заказов не найдено.', {
      reply_markup: { inline_keyboard: [filterBar] },
    });
    return;
  }

  const orderButtons = rows.map((r) => [
    {
      text: `#${r.order_number} · ${r.distributor_name} · ${STATUS_LABELS[r.status] ?? r.status} · ${r.total_amount.toFixed(0)} сом`,
      callback_data: `admin:order:${r.id}`,
    },
  ]);

  await ctx.reply(`📋 <b>Заказы</b> (${filter === 'all' ? 'все' : STATUS_LABELS[filter] ?? filter})`, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [...orderButtons, filterBar] },
  });
}

// ---------------------------------------------------------------------------
// admin:order:<id>  — order detail
// ---------------------------------------------------------------------------
type OrderItemRow = {
  product_name: string;
  qty: number;
  unit_price: number;
  total_price: number;
};

async function showOrderDetail(
  ctx: Context,
  db: Database.Database,
  orderId: number,
): Promise<void> {
  await ctx.answerCbQuery();

  const order = db
    .prepare(
      `SELECT o.*, d.name AS distributor_name, sp.store_name, sp.contact_full_name, sp.phone_primary,
              sa.address AS delivery_address
       FROM orders o
       JOIN distributors d ON d.id = o.distributor_id
       LEFT JOIN store_profiles sp ON sp.id = o.store_profile_id
       LEFT JOIN store_addresses sa ON sa.id = o.delivery_address_id
       WHERE o.id = ?`,
    )
    .get(orderId) as (OrderRow & {
    contact_full_name: string | null;
    phone_primary: string | null;
    delivery_address: string | null;
    customer_comment: string | null;
  }) | undefined;

  if (!order) {
    await ctx.reply('❌ Заказ не найден.');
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
    .map((it) => `  • ${it.product_name} × ${it.qty} × ${it.unit_price.toFixed(2)} = ${it.total_price.toFixed(2)} сом`)
    .join('\n');

  const text =
    `📋 <b>Заказ #${order.order_number}</b>\n` +
    `Статус: ${STATUS_LABELS[order.status] ?? order.status}\n` +
    `Дистрибьютор: ${order.distributor_name}\n` +
    `Магазин: ${order.store_name ?? '—'}\n` +
    `Контакт: ${(order as any).contact_full_name ?? '—'}\n` +
    `Телефон: ${(order as any).phone_primary ?? '—'}\n` +
    `Адрес: ${(order as any).delivery_address ?? '—'}\n` +
    `Комментарий: ${(order as any).customer_comment ?? '—'}\n\n` +
    `<b>Позиции:</b>\n${itemLines || '  (нет данных)'}\n\n` +
    `💰 Итого: <b>${order.total_amount.toFixed(2)} сом</b>\n` +
    `📅 ${order.created_at}`;

  await ctx.reply(text, {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: '◀ К списку заказов', callback_data: 'admin:orders:all' }]],
    },
  });
}

// ---------------------------------------------------------------------------
// admin:clients
// ---------------------------------------------------------------------------
type ClientRow = {
  store_name: string | null;
  contact_full_name: string | null;
  phone_primary: string | null;
  city: string | null;
  created_at: string;
};

async function showClients(ctx: Context, db: Database.Database): Promise<void> {
  await ctx.answerCbQuery();

  const rows = db
    .prepare(
      `SELECT store_name, contact_full_name, phone_primary, city, created_at
       FROM store_profiles WHERE registration_complete = 1
       ORDER BY created_at DESC LIMIT 20`,
    )
    .all() as ClientRow[];

  if (rows.length === 0) {
    await ctx.reply('👥 Клиентов пока нет.');
    return;
  }

  const lines = rows.map(
    (r, i) =>
      `${i + 1}. <b>${r.store_name ?? '—'}</b>\n` +
      `   👤 ${r.contact_full_name ?? '—'} | 📞 ${r.phone_primary ?? '—'} | 🏙 ${r.city ?? '—'}`,
  );

  await ctx.reply(`👥 <b>Клиенты (последние 20)</b>\n\n${lines.join('\n\n')}`, {
    parse_mode: 'HTML',
  });
}

// ---------------------------------------------------------------------------
// admin:billing  — prompt for period
// ---------------------------------------------------------------------------
async function promptBilling(ctx: Context): Promise<void> {
  await ctx.answerCbQuery();
  const tgId = ctx.from?.id;
  if (!tgId) return;
  billingDrafts.add(tgId);
  await ctx.reply(
    '💰 <b>Биллинг</b>\n\nВведите период в формате <code>YYYY-MM</code> (например, <code>2026-03</code>):',
    { parse_mode: 'HTML' },
  );
}

type BillingRow = {
  distributor_id: number;
  distributor_name: string;
  commission_percent: number;
  turnover: number;
};

async function showBillingReport(
  ctx: Context,
  db: Database.Database,
  period: string,
): Promise<void> {
  const rows = db
    .prepare(
      `SELECT d.id AS distributor_id, d.name AS distributor_name,
              d.commission_percent,
              COALESCE(SUM(o.total_amount), 0) AS turnover
       FROM distributors d
       LEFT JOIN orders o
         ON o.distributor_id = d.id
         AND o.billing_month = ?
         AND o.status NOT IN ('cancelled', 'rejected')
       GROUP BY d.id
       ORDER BY d.name`,
    )
    .all(period) as BillingRow[];

  if (rows.length === 0) {
    await ctx.reply('Данных за этот период нет.');
    return;
  }

  const lines = rows.map((r) => {
    const commission = (r.turnover * r.commission_percent) / 100;
    return (
      `🏢 <b>${r.distributor_name}</b>\n` +
      `   Оборот: ${r.turnover.toFixed(2)} сом | Комиссия: ${r.commission_percent}% = <b>${commission.toFixed(2)} сом</b>`
    );
  });

  await ctx.reply(
    `💰 <b>Отчёт за ${period}</b>\n\n${lines.join('\n\n')}`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '💾 Сохранить отчёт', callback_data: `admin:billing:save:${period}` }],
        ],
      },
    },
  );
}

async function saveBillingReport(
  ctx: Context,
  db: Database.Database,
  period: string,
): Promise<void> {
  await ctx.answerCbQuery();

  const rows = db
    .prepare(
      `SELECT d.id AS distributor_id, d.commission_percent,
              COALESCE(SUM(o.total_amount), 0) AS turnover
       FROM distributors d
       LEFT JOIN orders o
         ON o.distributor_id = d.id
         AND o.billing_month = ?
         AND o.status NOT IN ('cancelled', 'rejected')
       GROUP BY d.id`,
    )
    .all(period) as { distributor_id: number; commission_percent: number; turnover: number }[];

  const upsert = db.prepare(
    `INSERT INTO billing_reports
       (distributor_id, period_month, total_turnover, commission_percent, commission_amount, invoice_status, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', datetime('now'))
     ON CONFLICT(distributor_id, period_month) DO UPDATE SET
       total_turnover = excluded.total_turnover,
       commission_percent = excluded.commission_percent,
       commission_amount = excluded.commission_amount`,
  );

  const saveAll = db.transaction(() => {
    for (const r of rows) {
      const commission = (r.turnover * r.commission_percent) / 100;
      upsert.run(r.distributor_id, period, r.turnover, r.commission_percent, commission);
    }
  });
  saveAll();

  await ctx.reply(`✅ Отчёт за <b>${period}</b> сохранён.`, { parse_mode: 'HTML' });
}

// ---------------------------------------------------------------------------
// Text handler — called for all text messages to handle FSM steps
// ---------------------------------------------------------------------------
export async function handleAdminText(
  ctx: Context,
  tgId: number,
  text: string,
  db: Database.Database,
): Promise<boolean> {
  // Billing period input
  if (billingDrafts.has(tgId)) {
    billingDrafts.delete(tgId);
    if (!/^\d{4}-\d{2}$/.test(text.trim())) {
      await ctx.reply('⚠️ Неверный формат. Введите период как YYYY-MM, например 2026-03.');
      billingDrafts.add(tgId);
      return true;
    }
    await showBillingReport(ctx, db, text.trim());
    return true;
  }

  // Add distributor FSM
  const draft = addDistributorDrafts.get(tgId);
  if (!draft) return false;

  if (draft.step === 'name') {
    const name = text.trim();
    if (!name) {
      await ctx.reply('⚠️ Название не может быть пустым. Введите название дистрибьютора:');
      return true;
    }
    addDistributorDrafts.set(tgId, { step: 'commission', name });
    await ctx.reply('Введите процент комиссии (например, 5.5):');
    return true;
  }

  if (draft.step === 'commission') {
    const val = parseFloat(text.trim());
    if (isNaN(val) || val < 0 || val > 100) {
      await ctx.reply('⚠️ Введите корректный процент от 0 до 100:');
      return true;
    }
    addDistributorDrafts.set(tgId, { ...draft, step: 'chat_id', commission: val });
    await ctx.reply('Введите Telegram chat_id для уведомлений (или отправьте — чтобы пропустить):');
    return true;
  }

  if (draft.step === 'chat_id') {
    const chatId = text.trim() === '—' ? null : text.trim();
    db.prepare(
      `INSERT INTO distributors (name, commission_percent, admin_chat_id, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 1, datetime('now'), datetime('now'))`,
    ).run(draft.name!, draft.commission!, chatId);
    addDistributorDrafts.delete(tgId);
    await ctx.reply(
      `✅ Дистрибьютор <b>${draft.name}</b> добавлен.`,
      { parse_mode: 'HTML', reply_markup: adminMenuKeyboard },
    );
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Main callback router for admin:* callbacks
// ---------------------------------------------------------------------------
export async function handleAdminCallback(
  bot: Telegraf<Context>,
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<void> {
  if (!isAdmin(ctx)) {
    await ctx.answerCbQuery('⛔ Доступ запрещён.');
    return;
  }

  const tgId = ctx.from?.id;
  if (!tgId) return;

  if (data.startsWith('admin:pub:prod:')) {
    await ctx.answerCbQuery();
    const prodId = parseInt(data.slice('admin:pub:prod:'.length), 10);
    if (!isNaN(prodId)) {
      db.prepare("UPDATE products SET is_active = 1, updated_at = datetime('now') WHERE id = ?").run(prodId);
      await ctx.reply(`✅ Товар #${prodId} опубликован.`);
    }
    return;
  }

  if (data.startsWith('admin:rej:prod:')) {
    await ctx.answerCbQuery();
    const prodId = parseInt(data.slice('admin:rej:prod:'.length), 10);
    if (!isNaN(prodId)) {
      db.prepare("UPDATE products SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(prodId);
      await ctx.reply(`❌ Товар #${prodId} отклонён.`);
    }
    return;
  }

  if (data === 'admin:distributors') {
    await showDistributors(ctx, db);
    return;
  }

  if (data === 'admin:managers') {
    await showManagers(ctx, db);
    return;
  }

  if (data === 'admin:back') {
    await ctx.answerCbQuery();
    await ctx.reply('🔧 <b>Панель администратора</b>', { parse_mode: 'HTML', reply_markup: adminMenuKeyboard });
    return;
  }

  if (data.startsWith('admin:link:mgr:')) {
    const mgrTgId = data.slice('admin:link:mgr:'.length);
    await showLinkDistributorPicker(ctx, mgrTgId, db);
    return;
  }

  if (data.startsWith('admin:link:set:')) {
    await ctx.answerCbQuery();
    // format: admin:link:set:<tg_id>:<distributor_id>
    const rest = data.slice('admin:link:set:'.length);
    const lastColon = rest.lastIndexOf(':');
    const mgrTgId = rest.slice(0, lastColon);
    const distId = parseInt(rest.slice(lastColon + 1), 10);
    if (!mgrTgId || isNaN(distId)) { await ctx.reply('❌ Неверные параметры.'); return; }

    const existing = db.prepare('SELECT id FROM distributor_managers WHERE tg_id = ?').get(mgrTgId);
    if (existing) {
      db.prepare('UPDATE distributor_managers SET distributor_id = ?, is_active = 1 WHERE tg_id = ?').run(distId, mgrTgId);
    } else {
      db.prepare(
        `INSERT INTO distributor_managers (distributor_id, tg_id, is_active) VALUES (?, ?, 1)`,
      ).run(distId, mgrTgId);
    }
    const dist = db.prepare('SELECT name FROM distributors WHERE id = ?').get(distId) as { name: string } | undefined;
    await ctx.reply(`✅ Менеджер (${mgrTgId}) привязан к дистрибьютору <b>${dist?.name ?? distId}</b>.`, { parse_mode: 'HTML' });
    return;
  }

  if (data.startsWith('admin:approve:shop:')) {
    await ctx.answerCbQuery();
    const userId = parseInt(data.slice('admin:approve:shop:'.length), 10);
    if (isNaN(userId)) return;
    db.prepare("UPDATE store_profiles SET approval_status = 'approved' WHERE user_id = ?").run(userId);
    const userRow = db
      .prepare('SELECT tg_id FROM users WHERE id = ? LIMIT 1')
      .get(userId) as { tg_id: string } | undefined;
    if (userRow) {
      try {
        await bot.telegram.sendMessage(
          userRow.tg_id,
          '✅ <b>Ваша регистрация одобрена!</b>\n\nТеперь вы можете оформлять заказы. Нажмите /start чтобы начать.',
          { parse_mode: 'HTML' },
        );
      } catch (err) {
        log.error('Failed to notify shop_owner of approval:', err);
      }
    }
    await ctx.reply('✅ Регистрация магазина одобрена.');
    return;
  }

  if (data.startsWith('admin:reject:shop:')) {
    await ctx.answerCbQuery();
    const userId = parseInt(data.slice('admin:reject:shop:'.length), 10);
    if (isNaN(userId)) return;
    db.prepare("UPDATE store_profiles SET approval_status = 'rejected' WHERE user_id = ?").run(userId);
    const userRow = db
      .prepare('SELECT tg_id FROM users WHERE id = ? LIMIT 1')
      .get(userId) as { tg_id: string } | undefined;
    if (userRow) {
      try {
        await bot.telegram.sendMessage(
          userRow.tg_id,
          '❌ <b>Ваша заявка отклонена.</b>\n\nК сожалению, администратор отклонил вашу регистрацию. Пожалуйста, свяжитесь с поддержкой.',
          { parse_mode: 'HTML' },
        );
      } catch (err) {
        log.error('Failed to notify shop_owner of rejection:', err);
      }
    }
    await ctx.reply('❌ Регистрация магазина отклонена.');
    return;
  }

  if (data.startsWith('admin:approve:dist:')) {
    await ctx.answerCbQuery();
    const distTgId = data.slice('admin:approve:dist:'.length);
    db.prepare("UPDATE distributor_applications SET status = 'approved' WHERE tg_id = ?").run(distTgId);

    // Link the applicant to their chosen distributor in distributor_managers
    const app = db
      .prepare('SELECT full_name, phone, distributor_id FROM distributor_applications WHERE tg_id = ?')
      .get(distTgId) as { full_name: string | null; phone: string | null; distributor_id: number | null } | undefined;

    if (app?.distributor_id) {
      // Activate the distributor company (may have been created as pending is_active=0)
      db.prepare("UPDATE distributors SET is_active = 1, updated_at = datetime('now') WHERE id = ?").run(app.distributor_id);

      // Upsert distributor_managers: update if exists (even inactive), insert if not
      const alreadyLinked = db
        .prepare('SELECT id FROM distributor_managers WHERE tg_id = ?')
        .get(distTgId);
      if (alreadyLinked) {
        db.prepare(
          'UPDATE distributor_managers SET distributor_id = ?, full_name = ?, phone = ?, is_active = 1 WHERE tg_id = ?',
        ).run(app.distributor_id, app.full_name ?? null, app.phone ?? null, distTgId);
      } else {
        db.prepare(
          `INSERT INTO distributor_managers (distributor_id, tg_id, full_name, phone, is_active)
           VALUES (?, ?, ?, ?, 1)`,
        ).run(app.distributor_id, distTgId, app.full_name ?? null, app.phone ?? null);
      }
    }

    try {
      await bot.telegram.sendMessage(
        distTgId,
        '✅ <b>Ваша заявка одобрена!</b>\n\nВы теперь можете работать как менеджер дистрибьютора. Нажмите /start чтобы начать.',
        { parse_mode: 'HTML' },
      );
    } catch (err) {
      log.error('Failed to notify distributor_manager of approval:', err);
    }
    await ctx.reply('✅ Заявка дистрибьютора одобрена.');
    return;
  }

  if (data.startsWith('admin:reject:dist:')) {
    await ctx.answerCbQuery();
    const distTgId = data.slice('admin:reject:dist:'.length);
    db.prepare("UPDATE distributor_applications SET status = 'rejected' WHERE tg_id = ?").run(distTgId);
    try {
      await bot.telegram.sendMessage(
        distTgId,
        '❌ <b>Ваша заявка отклонена.</b>\n\nК сожалению, администратор отклонил вашу заявку. Пожалуйста, свяжитесь с поддержкой.',
        { parse_mode: 'HTML' },
      );
    } catch (err) {
      log.error('Failed to notify distributor_manager of rejection:', err);
    }
    await ctx.reply('❌ Заявка дистрибьютора отклонена.');
    return;
  }

  if (data === 'admin:catalog') {
    await ctx.answerCbQuery();
    await ctx.reply('📦 Управление каталогом — раздел в разработке.');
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

  if (data === 'admin:clients') {
    await showClients(ctx, db);
    return;
  }

  if (data === 'admin:billing') {
    await promptBilling(ctx);
    return;
  }

  if (data.startsWith('admin:billing:save:')) {
    const period = data.slice('admin:billing:save:'.length);
    await saveBillingReport(ctx, db, period);
    return;
  }

  if (data === 'admin:dist:add') {
    await ctx.answerCbQuery();
    addDistributorDrafts.set(tgId, { step: 'name' });
    await ctx.reply('➕ <b>Добавление дистрибьютора</b>\n\nВведите название:', {
      parse_mode: 'HTML',
    });
    return;
  }

  if (data.startsWith('admin:dist:toggle:')) {
    await ctx.answerCbQuery();
    const distId = parseInt(data.slice('admin:dist:toggle:'.length), 10);
    const dist = new DistributorsRepository(db).findById(distId);
    if (!dist) { await ctx.reply('❌ Дистрибьютор не найден.'); return; }
    const newActive = dist.is_active ? 0 : 1;
    db.prepare('UPDATE distributors SET is_active = ?, updated_at = datetime(\'now\') WHERE id = ?').run(newActive, distId);
    await ctx.reply(
      `${newActive ? '🟢 Активирован' : '🔴 Деактивирован'}: <b>${dist.name}</b>`,
      { parse_mode: 'HTML' },
    );
    return;
  }

  if (data.startsWith('admin:dist:edit:')) {
    await ctx.answerCbQuery();
    await ctx.reply('✏️ Редактирование дистрибьютора — раздел в разработке.');
    return;
  }

  if (data === 'admin:export') {
    await ctx.answerCbQuery();
    const dists = db
      .prepare('SELECT id, name FROM distributors WHERE is_active = 1 ORDER BY name')
      .all() as { id: number; name: string }[];
    if (dists.length === 0) {
      await ctx.reply('Нет активных дистрибьюторов.');
      return;
    }
    await ctx.reply('📊 <b>Экспорт</b>\n\nВыберите дистрибьютора:', {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: dists.map((d) => [
          { text: d.name, callback_data: `admin:export:dist:${d.id}` },
        ]),
      },
    });
    return;
  }

  if (data.startsWith('admin:export:dist:')) {
    await ctx.answerCbQuery();
    const distId = parseInt(data.slice('admin:export:dist:'.length), 10);
    if (isNaN(distId)) return;
    // Build last 3 months
    const now = new Date();
    const months: string[] = [];
    for (let i = 0; i < 3; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      months.push(`${d.getFullYear()}-${mm}`);
    }
    await ctx.reply('📅 Выберите месяц:', {
      reply_markup: {
        inline_keyboard: months.map((m) => [
          { text: m, callback_data: `admin:export:month:${distId}:${m}` },
        ]),
      },
    });
    return;
  }

  if (data.startsWith('admin:export:month:')) {
    await ctx.answerCbQuery();
    const parts = data.slice('admin:export:month:'.length).split(':');
    if (parts.length < 2) return;
    const distId = parseInt(parts[0], 10);
    const month = parts[1];
    if (isNaN(distId) || !/^\d{4}-\d{2}$/.test(month)) return;
    try {
      const buffer = await buildDistributorExcel(db, distId, month);
      await ctx.replyWithDocument({
        source: buffer,
        filename: `orders_dist${distId}_${month}.xlsx`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Неизвестная ошибка';
      await ctx.reply(`❌ Ошибка при генерации файла: ${msg}`);
    }
    return;
  }
}
