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
  notifyBuyer,
  OrderV2Notification,
} from '../../services/notifications.service';
import { getShopMainKeyboard } from '../keyboards/shop-main';
import { FavoritesRepository } from '../../db/repositories/favorites.repository';
import { createLogger } from '../../utils/logger';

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
type CheckoutStep = 'select_address' | 'enter_comment' | 'confirm';

type CheckoutDraft = {
  step: CheckoutStep;
  addressId: number | null;
  addressText: string;
  comment: string | null;
};

const checkoutDrafts = new Map<number, CheckoutDraft>();

export function isCheckoutTextActive(tgId: number): boolean {
  return checkoutDrafts.get(tgId)?.step === 'enter_comment';
}

function clearCheckoutDraft(tgId: number): void {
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
// Step: show comment prompt after address chosen
// ---------------------------------------------------------------------------
async function askComment(ctx: Context): Promise<void> {
  await ctx.reply(
    ' Комментарий к заказу (или нажмите Пропустить):',
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: ' Пропустить', callback_data: 'ck:skip_comment' }],
          [{ text: ' Отменить', callback_data: 'ck:cancel' }],
        ],
      },
    },
  );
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
    checkoutDrafts.set(tgId, {
      step: 'enter_comment',
      addressId: addr.id,
      addressText: addr.address,
      comment: null,
    });
    await askComment(ctx);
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
// Public: handle free-text input (comment step)
// ---------------------------------------------------------------------------
export async function handleCheckoutText(
  ctx: Context,
  tgId: number,
  text: string,
  db: Database.Database,
): Promise<boolean> {
  const draft = checkoutDrafts.get(tgId);
  if (!draft || draft.step !== 'enter_comment') return false;

  draft.comment = text.trim() || null;
  draft.step = 'confirm';
  checkoutDrafts.set(tgId, draft);

  await showSummary(ctx, draft, db, tgId);
  return true;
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

    checkoutDrafts.set(tgId, {
      step: 'enter_comment',
      addressId: addr.id,
      addressText: addr.address,
      comment: null,
    });
    await askComment(ctx);
    return true;
  }

  // ck:skip_comment  no comment
  if (data === 'ck:skip_comment') {
    const draft = checkoutDrafts.get(tgId);
    if (!draft) { await ctx.reply(' Сессия истекла. Начните с /catalog.'); return true; }
    draft.comment = null;
    draft.step = 'confirm';
    checkoutDrafts.set(tgId, draft);
    await showSummary(ctx, draft, db, tgId);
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
  const results: Array<{ orderNumber: string; distributorName: string; total: number }> = [];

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
      void notifyBuyer(bot, notification, distributor!, user.tg_id);
    }

    // Clear cart after all orders created
    cartRepo.clearCart(user.id);

    // Confirm to buyer
    const lines = [' <b>Заказы оформлены!</b>\n'];
    for (const r of results) {
      lines.push(
        ` <b>${r.orderNumber}</b>\n` +
        ` ${escapeHtml(r.distributorName)}\n` +
        ` ${r.total.toFixed(2)} сом\n` +
        ` Статус:  Передан дистрибьютору`,
      );
    }
    lines.push('\nМы уведомим вас об изменении статуса.');

    const hasFav = new FavoritesRepository(db).count(user.id) > 0;
    await ctx.reply(lines.join('\n\n'), {
      parse_mode: 'HTML',
      reply_markup: getShopMainKeyboard(hasFav),
    });
    await ctx.reply('📋 Используйте кнопку «📋 Мои заказы» для просмотра истории заказов.');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Неизвестная ошибка';
    log.error('processConfirm error:', err);
    await ctx.reply(` Ошибка при оформлении заказа: ${msg}`);
  }
}