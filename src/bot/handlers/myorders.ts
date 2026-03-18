import { Context } from 'telegraf';
import type { InlineKeyboardMarkup } from 'telegraf/types';
import Database from 'better-sqlite3';
import { UsersRepository } from '../../db/repositories/users.repository';
import { StoreProfilesRepository } from '../../db/repositories/store-profiles.repository';
import { CartRepository } from '../../db/repositories/cart.repository';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ORDERS_LIMIT = 10;

const STATUS_LABELS: Record<string, string> = {
  new: '\ud83d\udd95 \u041d\u043e\u0432\u044b\u0439',
  transmitted: '\u23f3 \u0412 \u043e\u0431\u0440\u0430\u0431\u043e\u0442\u043a\u0435',
  accepted: '\u2705 \u041f\u0440\u0438\u043d\u044f\u0442',
  rejected: '\u274c \u041e\u0442\u043a\u043b\u043e\u043d\u0451\u043d',
  in_delivery: '\ud83d\ude9a \u0412 \u0434\u043e\u0441\u0442\u0430\u0432\u043a\u0435',
  completed: '\ud83c\udfc1 \u0412\u044b\u043f\u043e\u043b\u043d\u0435\u043d',
  cancelled: '\u26d4 \u041e\u0442\u043c\u0435\u043d\u0451\u043d',
};

// ---------------------------------------------------------------------------
// Local row types
// ---------------------------------------------------------------------------

type OrderListRow = {
  id: number;
  order_number: string;
  status: string;
  total_amount: number;
  created_at: string;
  distributor_name: string;
  product_names: string | null;
};

type OrderDetailRow = {
  id: number;
  order_number: string;
  status: string;
  total_amount: number;
  customer_comment: string | null;
  created_at: string;
  updated_at: string;
  distributor_name: string;
  delivery_address: string | null;
};

type OrderItemRow = {
  qty: number;
  unit_price: number;
  total_price: number;
  product_name: string;
  product_id: number;
  stock_status: string;
  min_order_qty: number;
};

// ---------------------------------------------------------------------------
// Callback helpers
// ---------------------------------------------------------------------------

export function isMyOrdersCallback(data: string): boolean {
  return data.startsWith('mo:') || data.startsWith('order:repeat:') || data === 'order:repeat_last';
}

function encodeDetail(orderId: number): string {
  return `mo:${orderId}`;
}

function decodeDetail(data: string): number | null {
  const parts = data.split(':');
  if (parts.length !== 2 || parts[0] !== 'mo') return null;
  const id = Number(parts[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function decodeRepeat(data: string): number | null {
  if (!data.startsWith('order:repeat:')) return null;
  const id = Number(data.slice('order:repeat:'.length));
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function shortOrderNumber(orderNumber: string): string {
  // "ORD-20260314-0005" → "#0005"
  const parts = orderNumber.split('-');
  return '#' + (parts[parts.length - 1] ?? orderNumber);
}

// ---------------------------------------------------------------------------
// /myorders  list view
// ---------------------------------------------------------------------------

export async function handleMyOrders(ctx: Context, db: Database.Database): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const user = new UsersRepository(db).findByTgId(tgId);
  if (!user) {
    await ctx.reply('\u0421\u043d\u0430\u0447\u0430\u043b\u0430 \u043d\u0430\u0436\u043c\u0438\u0442\u0435 /start.');
    return;
  }

  const profile = new StoreProfilesRepository(db).findByUserId(user.id);
  if (!profile) {
    await ctx.reply('\u041f\u0440\u043e\u0444\u0438\u043b\u044c \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d. \u041f\u0440\u043e\u0439\u0434\u0438\u0442\u0435 \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044e \u0447\u0435\u0440\u0435\u0437 /start.');
    return;
  }

  const orders = db
    .prepare(
      `SELECT o.id, o.order_number, o.status, o.total_amount, o.created_at,
              d.name AS distributor_name,
              (SELECT GROUP_CONCAT(p.name, ', ')
               FROM order_items oi2
               JOIN products p ON p.id = oi2.product_id
               WHERE oi2.order_id = o.id
               LIMIT 3) AS product_names
       FROM orders o
       JOIN distributors d ON d.id = o.distributor_id
       WHERE o.store_profile_id = ?
       ORDER BY o.created_at DESC
       LIMIT ${ORDERS_LIMIT}`,
    )
    .all(profile.id) as OrderListRow[];

  if (orders.length === 0) {
    await ctx.reply(
      '\ud83d\udccb \u0423 \u0432\u0430\u0441 \u043f\u043e\u043a\u0430 \u043d\u0435\u0442 \u0437\u0430\u043a\u0430\u0437\u043e\u0432. \u041d\u0430\u0447\u043d\u0438\u0442\u0435 \u0441 \u00ab\ud83d\udce6 \u0417\u0430\u043a\u0430\u0437\u0430\u0442\u044c\u00bb.',
    );
    return;
  }

  const lines = ['\ud83d\udccb <b>\u041c\u043e\u0438 \u0437\u0430\u043a\u0430\u0437\u044b</b>\n'];
  for (const o of orders) {
    const statusLabel = STATUS_LABELS[o.status] ?? o.status;
    const date = o.created_at.slice(0, 10);
    const short = shortOrderNumber(o.order_number);
    let line = `<b>${escapeHtml(short)}</b> \u00b7 ${escapeHtml(o.distributor_name)} \u00b7 ${statusLabel} \u00b7 ${o.total_amount.toFixed(2)} \u0441\u043e\u043c \u00b7 ${date}`;
    if (o.product_names) {
      const truncated =
        o.product_names.length > 60 ? o.product_names.slice(0, 60) + '...' : o.product_names;
      line += `\n\u0422\u043e\u0432\u0430\u0440\u044b: ${escapeHtml(truncated)}`;
    }
    lines.push(line);
  }

  const keyboard: InlineKeyboardMarkup = {
    inline_keyboard: orders.map((o) => [
      {
        text: `${shortOrderNumber(o.order_number)} \u2014 ${STATUS_LABELS[o.status] ?? o.status} \u2192`,
        callback_data: encodeDetail(o.id),
      },
    ]),
  };

  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: keyboard });
}

// ---------------------------------------------------------------------------
// Callback router  mo:<id> and order:repeat:<id>
// ---------------------------------------------------------------------------

export async function handleRepeatLastOrder(
  ctx: Context,
  db: Database.Database,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;
  const lastOrder = db
    .prepare(
      `SELECT o.id FROM orders o
       JOIN store_profiles sp ON sp.id = o.store_profile_id
       JOIN users u ON u.id = sp.user_id
       WHERE u.tg_id = ?
       ORDER BY o.created_at DESC LIMIT 1`,
    )
    .get(String(tgId)) as { id: number } | undefined;
  if (!lastOrder) {
    await ctx.reply('У вас пока нет заказов для повтора.');
    return;
  }
  await repeatOrder(ctx, lastOrder.id, db);
}

export async function handleMyOrdersCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<boolean> {
  // Repeat last order
  if (data === 'order:repeat_last') {
    await ctx.answerCbQuery();
    await handleRepeatLastOrder(ctx, db);
    return true;
  }

  // Detail view
  const detailId = decodeDetail(data);
  if (detailId !== null) {
    await ctx.answerCbQuery();
    await showOrderDetail(ctx, detailId, db);
    return true;
  }

  // Repeat order
  const repeatId = decodeRepeat(data);
  if (repeatId !== null) {
    await ctx.answerCbQuery();
    await repeatOrder(ctx, repeatId, db);
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Detail view
// ---------------------------------------------------------------------------

async function showOrderDetail(
  ctx: Context,
  orderId: number,
  db: Database.Database,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  // Auth: ensure order belongs to this user's store_profile
  const user = new UsersRepository(db).findByTgId(tgId);
  const profile = user ? new StoreProfilesRepository(db).findByUserId(user.id) : null;
  if (!profile) {
    await ctx.reply('\u041f\u0440\u043e\u0444\u0438\u043b\u044c \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d.');
    return;
  }

  const order = db
    .prepare(
      `SELECT o.id, o.order_number, o.status, o.total_amount,
              o.customer_comment, o.created_at, o.updated_at,
              d.name AS distributor_name,
              sa.address AS delivery_address
       FROM orders o
       JOIN distributors d ON d.id = o.distributor_id
       LEFT JOIN store_addresses sa ON sa.id = o.delivery_address_id
       WHERE o.id = ? AND o.store_profile_id = ?
       LIMIT 1`,
    )
    .get(orderId, profile.id) as OrderDetailRow | undefined;

  if (!order) {
    await ctx.reply(`\u26a0\ufe0f \u0417\u0430\u043a\u0430\u0437 #${orderId} \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d.`);
    return;
  }

  const items = db
    .prepare(
      `SELECT oi.qty, oi.unit_price, oi.total_price,
              p.name AS product_name, p.id AS product_id,
              p.stock_status, p.min_order_qty
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ?`,
    )
    .all(orderId) as OrderItemRow[];

  const statusLabel = STATUS_LABELS[order.status] ?? order.status;

  const lines: string[] = [
    `\ud83e\uddfe <b>\u0417\u0430\u043a\u0430\u0437 #${escapeHtml(order.order_number)}</b>`,
    ``,
    `\ud83c\udfe2 <b>\u0414\u0438\u0441\u0442\u0440\u0438\u0431\u044c\u044e\u0442\u043e\u0440:</b> ${escapeHtml(order.distributor_name)}`,
    `\ud83d\udccb <b>\u0421\u0442\u0430\u0442\u0443\u0441:</b> ${statusLabel}`,
    `\ud83d\udccd <b>\u0410\u0434\u0440\u0435\u0441:</b> ${escapeHtml(order.delivery_address) || '\u2014'}`,
    `\ud83d\udcac <b>\u041a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439:</b> ${escapeHtml(order.customer_comment) || '\u2014'}`,
    `\ud83d\udcc5 <b>\u0421\u043e\u0437\u0434\u0430\u043d:</b> ${order.created_at.slice(0, 16).replace('T', ' ')}`,
    ``,
    `\ud83d\udce6 <b>\u041f\u043e\u0437\u0438\u0446\u0438\u0438:</b>`,
  ];

  for (const item of items) {
    lines.push(
      `  \u2022 ${escapeHtml(item.product_name)} \u00d7 ${item.qty} \u00d7 ${item.unit_price} = <b>${item.total_price.toFixed(2)} \u0441\u043e\u043c</b>`,
    );
  }

  lines.push(``, `\ud83d\udcb0 <b>\u0418\u0442\u043e\u0433\u043e: ${order.total_amount.toFixed(2)} \u0441\u043e\u043c</b>`);

  await ctx.reply(lines.join('\n'), {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '\ud83d\udd04 \u041f\u043e\u0432\u0442\u043e\u0440\u0438\u0442\u044c \u0437\u0430\u043a\u0430\u0437', callback_data: `order:repeat:${order.id}` }],
        [{ text: '\u2190 \u041c\u043e\u0438 \u0437\u0430\u043a\u0430\u0437\u044b', callback_data: 'menu:myorders' }],
      ],
    },
  });
}

// ---------------------------------------------------------------------------
// Repeat order
// ---------------------------------------------------------------------------

async function repeatOrder(
  ctx: Context,
  orderId: number,
  db: Database.Database,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const user = new UsersRepository(db).findByTgId(tgId);
  if (!user) return;

  const profile = new StoreProfilesRepository(db).findByUserId(user.id);
  if (!profile) return;

  // Auth check
  const orderRow = db
    .prepare(`SELECT id FROM orders WHERE id = ? AND store_profile_id = ? LIMIT 1`)
    .get(orderId, profile.id);
  if (!orderRow) {
    await ctx.reply(`\u26a0\ufe0f \u0417\u0430\u043a\u0430\u0437 #${orderId} \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d.`);
    return;
  }

  const items = db
    .prepare(
      `SELECT oi.qty, oi.unit_price,
              p.id AS product_id, p.stock_status, p.min_order_qty, p.name AS product_name
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ?`,
    )
    .all(orderId) as OrderItemRow[];

  const cartRepo = new CartRepository(db);
  const skipped: string[] = [];
  let added = 0;

  for (const item of items) {
    if (item.stock_status === 'out_of_stock') {
      skipped.push(item.product_name);
      continue;
    }
    cartRepo.addItem(user.id, item.product_id, item.qty);
    added++;
  }

  const replyLines: string[] = [];

  if (added > 0) {
    replyLines.push(`\u2705 ${added} \u0442\u043e\u0432. \u0434\u043e\u0431\u0430\u0432\u043b\u0435\u043d\u043e \u0432 \u043a\u043e\u0440\u0437\u0438\u043d\u0443. \u041f\u0435\u0440\u0435\u0439\u0434\u0438\u0442\u0435 \u0432 \u043a\u043e\u0440\u0437\u0438\u043d\u0443 \u0434\u043b\u044f \u043e\u0444\u043e\u0440\u043c\u043b\u0435\u043d\u0438\u044f.`);
  }
  if (skipped.length > 0) {
    replyLines.push(`\u274c \u041f\u0440\u043e\u043f\u0443\u0449\u0435\u043d\u043e (\u043d\u0435\u0442 \u0432 \u043d\u0430\u043b\u0438\u0447\u0438\u0438): ${skipped.map(escapeHtml).join(', ')}`);
  }
  if (added === 0) {
    replyLines.push('\ud83d\ude14 \u0412\u0441\u0435 \u0442\u043e\u0432\u0430\u0440\u044b \u0438\u0437 \u044d\u0442\u043e\u0433\u043e \u0437\u0430\u043a\u0430\u0437\u0430 \u043d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u043d\u044b \u0434\u043b\u044f \u043f\u043e\u0432\u0442\u043e\u0440\u043d\u043e\u0433\u043e \u0437\u0430\u043a\u0430\u0437\u0430.');
    await ctx.reply(replyLines.join('\n'), { parse_mode: 'HTML' });
    return;
  }

  await ctx.reply(replyLines.join('\n'), {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '\ud83d\uded2 \u041f\u0435\u0440\u0435\u0439\u0442\u0438 \u0432 \u043a\u043e\u0440\u0437\u0438\u043d\u0443', callback_data: 'cart:view' }],
      ],
    },
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}