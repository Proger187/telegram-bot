import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { CartRepository } from '../../db/repositories/cart.repository';
import { UsersRepository } from '../../db/repositories/users.repository';
import { StoreProfilesRepository } from '../../db/repositories/store-profiles.repository';
import { StoreAddressesRepository, StoreAddressEntity } from '../../db/repositories/store-addresses.repository';
import { DistributorsRepository } from '../../db/repositories/distributors.repository';
import { OrdersService, CreateOrderV2Input } from '../../services/orders.service';
import {
  notifyDistributorManagers,
  notifyAdmin,
  OrderV2Notification,
} from '../../services/notifications.service';
import { config } from '../../config/env';
import { getShopMainKeyboard } from '../keyboards/shop-main';
import { FavoritesRepository } from '../../db/repositories/favorites.repository';
import { createLogger } from '../../utils/logger';
import { appendOrderToExcel } from '../../services/orders-excel-sync.service';

const log = createLogger('checkout');

// ---------------------------------------------------------------------------
// Callback-data prefix
// ---------------------------------------------------------------------------
export const CB_CHECKOUT = 'ck';

export function isCheckoutCallback(data: string): boolean {
  return data.startsWith(`${CB_CHECKOUT}:`);
}

// ---------------------------------------------------------------------------
// Checkout FSM draft (in-memory per user)
// ---------------------------------------------------------------------------
type CheckoutStep = 'select_address' | 'confirm';

type CheckoutDraft = {
  step: CheckoutStep;
  addressId: number | null;
  addressText: string;
  comment: string | null;
};

const checkoutDrafts = new Map<number, CheckoutDraft>();



export function clearCheckoutDraft(tgId: number): void {
  checkoutDrafts.delete(tgId);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildSummaryText(
  items: Array<{ product_name: string; qty: number; unit_price: number }>,
  total: number,
  addressText: string,
  comment: string | null,
): string {
  const lines: string[] = ['<b> Подтверждение заказа</b>\n'];

  items.forEach((item, i) => {
    const sub = (item.qty * item.unit_price).toFixed(2);
    lines.push(`${i + 1}. ${escapeHtml(item.product_name)}\n   ${item.qty}  ${item.unit_price.toFixed(2)} = <b>${sub} сом</b>`);
  });

  lines.push('');
  lines.push(` <b>Итого: ${total.toFixed(2)} сом</b>`);
  lines.push(` <b>Адрес:</b> ${escapeHtml(addressText)}`);
  if (comment) lines.push(` <b>Комментарий:</b> ${escapeHtml(comment)}`);

  return lines.join('\n');
}

function addressKeyboard(addresses: StoreAddressEntity[]) {
  return {
    inline_keyboard: [
      ...addresses.map((a) => [
        {
          text: `${a.is_default ? ' ' : ''}${a.address}${a.comment ? ` (${a.comment})` : ''}`,
          callback_data: `ck:addr:${a.id}`,
        },
      ]),
      [{ text: ' Отменить', callback_data: 'ck:cancel' }],
    ],
  };
}

function confirmKeyboard() {
  return {
    inline_keyboard: [
      [{ text: ' Подтвердить', callback_data: 'ck:confirm' }],
      [
        { text: ' Изменить адрес', callback_data: 'ck:change_addr' },
        { text: ' Отменить', callback_data: 'ck:cancel' },
      ],
    ],
  };
}

// ---------------------------------------------------------------------------
// Step: show order summary + confirm buttons
// ---------------------------------------------------------------------------
async function showSummary(ctx: Context, draft: CheckoutDraft, db: Database.Database, tgId: number): Promise<void> {
  const usersRepo = new UsersRepository(db);
  const user = usersRepo.findByTgId(tgId);
  if (!user) return;

  const cartRepo = new CartRepository(db);
  const items = cartRepo.getItems(user.id);
  const total = cartRepo.getTotal(user.id);

  const text = buildSummaryText(items, total, draft.addressText, draft.comment);
  await ctx.reply(text, { parse_mode: 'HTML', reply_markup: confirmKeyboard() });
}

// ---------------------------------------------------------------------------
// Public: start checkout (called from cart.handler.ts on cart:checkout)
// ---------------------------------------------------------------------------
export async function startCheckout(ctx: Context, db: Database.Database): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const usersRepo = new UsersRepository(db);
  const user = usersRepo.findByTgId(tgId);
  if (!user) { await ctx.reply('Пожалуйста, начните с /start.'); return; }

  const cartRepo = new CartRepository(db);
  const items = cartRepo.getItems(user.id);

  if (items.length === 0) {
    await ctx.reply(' Ваша корзина пуста.');
    return;
  }

  const profilesRepo = new StoreProfilesRepository(db);
  const profile = profilesRepo.findByUserId(user.id);
  if (!profile) {
    await ctx.reply(' Завершите регистрацию профиля перед оформлением заказа.');
    return;
  }

  const addrsRepo = new StoreAddressesRepository(db);
  const addresses = addrsRepo.listByProfile(profile.id);

  if (addresses.length === 0) {
    await ctx.reply(' Добавьте адрес доставки в профиле ( Мои данные  Адреса доставки).');
    return;
  }

  if (addresses.length === 1) {
    // Auto-select single address
    const addr = addresses[0]!;
    const draft: CheckoutDraft = {
      step: 'confirm',
      addressId: addr.id,
      addressText: addr.address,
      comment: null,
    };
    checkoutDrafts.set(tgId, draft);
    await showSummary(ctx, draft, db, tgId);
    return;
  }

  // Multiple addresses  let user pick
  checkoutDrafts.set(tgId, {
    step: 'select_address',
    addressId: null,
    addressText: '',
    comment: null,
  });

  await ctx.reply(' Выберите адрес доставки:', { reply_markup: addressKeyboard(addresses) });
}

// ---------------------------------------------------------------------------
// Public: callback router (ck:*)
// ---------------------------------------------------------------------------
export async function handleCheckoutCallback(
  bot: Telegraf<Context>,
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  await ctx.answerCbQuery().catch(() => {});

  // ck:cancel
  if (data === 'ck:cancel') {
    clearCheckoutDraft(tgId);
    await ctx.reply(' Оформление заказа отменено.');
    return true;
  }

  // ck:addr:<id>  address chosen
  if (data.startsWith('ck:addr:')) {
    const addrId = parseInt(data.slice('ck:addr:'.length), 10);
    const addrsRepo = new StoreAddressesRepository(db);
    const usersRepo = new UsersRepository(db);
    const profilesRepo = new StoreProfilesRepository(db);
    const user = usersRepo.findByTgId(tgId);
    if (!user) return true;
    const profile = profilesRepo.findByUserId(user.id);
    if (!profile) return true;
    const addrs = addrsRepo.listByProfile(profile.id);
    const addr = addrs.find((a) => a.id === addrId);
    if (!addr) { await ctx.reply(' Адрес не найден.'); return true; }

    const newDraft: CheckoutDraft = {
      step: 'confirm',
      addressId: addr.id,
      addressText: addr.address,
      comment: null,
    };
    checkoutDrafts.set(tgId, newDraft);
    await showSummary(ctx, newDraft, db, tgId);
    return true;
  }

  // ck:change_addr  go back to address selection
  if (data === 'ck:change_addr') {
    const draft = checkoutDrafts.get(tgId);
    if (!draft) { await ctx.reply(' Сессия истекла.'); return true; }
    draft.step = 'select_address';
    checkoutDrafts.set(tgId, draft);

    const usersRepo = new UsersRepository(db);
    const profilesRepo = new StoreProfilesRepository(db);
    const addrsRepo = new StoreAddressesRepository(db);
    const user = usersRepo.findByTgId(tgId);
    if (!user) return true;
    const profile = profilesRepo.findByUserId(user.id);
    if (!profile) return true;
    const addrs = addrsRepo.listByProfile(profile.id);
    await ctx.reply(' Выберите адрес доставки:', { reply_markup: addressKeyboard(addrs) });
    return true;
  }

  // ck:confirm  create orders
  if (data === 'ck:confirm') {
    const draft = checkoutDrafts.get(tgId);
    if (!draft || draft.step !== 'confirm') {
      await ctx.reply(' Сессия истекла. Начните с /catalog.');
      return true;
    }
    await processConfirm(bot, ctx, tgId, draft, db);
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Create orders (one per distributor) and notify
// ---------------------------------------------------------------------------
async function processConfirm(
  bot: Telegraf<Context>,
  ctx: Context,
  tgId: number,
  draft: CheckoutDraft,
  db: Database.Database,
): Promise<void> {
  clearCheckoutDraft(tgId);

  const usersRepo = new UsersRepository(db);
  const profilesRepo = new StoreProfilesRepository(db);
  const distributorsRepo = new DistributorsRepository(db);
  const cartRepo = new CartRepository(db);

  const user = usersRepo.findByTgId(tgId);
  if (!user) { await ctx.reply(' Пользователь не найден.'); return; }

  const profile = profilesRepo.findByUserId(user.id);
  if (!profile) { await ctx.reply(' Профиль не найден.'); return; }

  const allCartItems = cartRepo.getItems(user.id);
  if (allCartItems.length === 0) { await ctx.reply(' Корзина пуста.'); return; }

  // Filter out items that are no longer available
  const outOfStock = allCartItems.filter((item) => item.stock_status === 'out_of_stock');
  const cartItems = allCartItems.filter((item) => item.stock_status !== 'out_of_stock');

  if (outOfStock.length > 0) {
    const names = outOfStock.map((i) => i.product_name).join('\n• ');
    await ctx.reply(
      `⚠️ Следующие товары недоступны и исключены из заказа:\n• ${names}`,
    );
  }

  if (cartItems.length === 0) {
    await ctx.reply('❌ Все товары в корзине недоступны. Пожалуйста, обновите корзину.');
    return;
  }

  // Group cart items by distributor
  const byDistributor = new Map<number, typeof cartItems>();
  for (const item of cartItems) {
    const bucket = byDistributor.get(item.distributor_id) ?? [];
    bucket.push(item);
    byDistributor.set(item.distributor_id, bucket);
  }

  const ordersService = new OrdersService(db);
  const results: Array<{ orderNumber: string; distributorName: string; total: number; orderId: number }> = [];
  const deliveryAddress = draft.addressId !== null
    ? (db.prepare('SELECT address FROM store_addresses WHERE id = ?').get(draft.addressId) as { address: string } | undefined)
    : undefined;

  try {
    for (const [distributorId, distItems] of byDistributor.entries()) {
      const input: CreateOrderV2Input = {
        storeProfileId: profile.id,
        distributorId,
        deliveryAddressId: draft.addressId,
        customerComment: draft.comment,
        items: distItems.map((ci) => ({
          productId: ci.product_id,
          qty: ci.qty,
          unitPrice: ci.unit_price,
        })),
      };

      const result = ordersService.createOrder(input);

      const distributor = distributorsRepo.findById(distributorId);
      results.push({
        orderNumber: result.orderNumber,
        distributorName: distributor?.name ?? `Дистрибьютор #${distributorId}`,
        total: result.totalAmount,
        orderId: result.orderId,
      });

      const notification: OrderV2Notification = {
        orderId: result.orderId,
        orderNumber: result.orderNumber,
        totalAmount: result.totalAmount,
        distributorId: result.distributorId,
        customerComment: input.customerComment,
        deliveryAddressId: input.deliveryAddressId,
      };

      // Fire-and-forget notifications — errors are logged inside each function
      void notifyDistributorManagers(bot, distributorId, notification, distItems, profile, db);
      void notifyAdmin(bot, notification, profile, db);
    }

    // Clear cart after all orders created
    cartRepo.clearCart(user.id);

    // Fire-and-forget: append each order to the living CRM Excel log
    for (const r of results) {
      const productNames = db.prepare(`
        SELECT GROUP_CONCAT(p.name || ' ×' || oi.qty, ', ') AS products
        FROM order_items oi
        JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = ?
      `).get(r.orderId) as { products: string } | undefined;

      void appendOrderToExcel({
        orderNumber:  r.orderNumber,
        createdAt:    new Date().toISOString().slice(0, 16).replace('T', ' '),
        storeName:    profile.store_name ?? '',
        contactName:  profile.contact_full_name ?? '',
        phone:        profile.phone_primary ?? '',
        address:      deliveryAddress?.address ?? '',
        products:     productNames?.products ?? '',
        distributor:  r.distributorName,
        deliveryTime: profile.preferred_delivery_time ?? '',
        total:        r.total,
        commission:   Math.round(r.total * 0.05 * 100) / 100,
        status:       'В обработке',
      });
    }

    // Build ONE combined confirmation message for the buyer
    const confirmLines = ['✅ <b>Заказы оформлены!</b>', '', '📋 Ваши заказы:'];
    for (const r of results) {
      confirmLines.push(
        '',
        `🧾 <b>#${escapeHtml(r.orderNumber)}</b> — ${escapeHtml(r.distributorName)}`,
        `💰 ${r.total.toFixed(2)} сом · ⏳ В обработке`,
      );
    }
    confirmLines.push(
      '',
      '📦 Ожидаемые сроки доставки: 1–3 рабочих дня.',
    );
    if (config.HOTLINE_CONTACT) {
      confirmLines.push(`📞 По вопросам доставки: ${config.HOTLINE_CONTACT}`);
    }
    confirmLines.push('', 'Мы уведомим вас об изменении статуса заказа.');

    const hasFav = new FavoritesRepository(db).count(user.id) > 0;
    const hasOrders = true; // we just created at least one order
    await ctx.reply(confirmLines.join('\n'), {
      parse_mode: 'HTML',
      reply_markup: getShopMainKeyboard(hasFav, hasOrders),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Неизвестная ошибка';
    log.error('processConfirm error:', err);
    await ctx.reply(` Ошибка при оформлении заказа: ${msg}`);
  }
}