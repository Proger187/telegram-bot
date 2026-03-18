import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { CatalogService } from '../../services/catalog.service';
import { CartRepository } from '../../db/repositories/cart.repository';
import { UsersRepository } from '../../db/repositories/users.repository';
import { OrderDraft, OrderDraftStep, getDraft, setDraft, clearDraft } from './order-draft';
import { isCatalogCallback, handleCatalogCallback } from '../handlers/catalog.callbacks';
import { isCheckoutCallback, handleCheckoutCallback } from '../handlers/checkout.callbacks';

export type { OrderDraft, OrderDraftStep };
export { getDraft, clearDraft };

// ---------------------------------------------------------------------------
// Callback-data prefix for flow-level actions
// ---------------------------------------------------------------------------
const CB_FLOW = 'of'; // of:cancel | of:start

export function isFlowCallback(data: string): boolean {
  return (
    isCatalogCallback(data) ||
    data.startsWith(`${CB_FLOW}:`) ||
    isCheckoutCallback(data)
  );
}

// ---------------------------------------------------------------------------
// Start the order flow: show distributor selection screen
// ---------------------------------------------------------------------------
export async function startOrderFlow(ctx: Context, db: Database.Database): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const catalog = new CatalogService(db);
  const distributors = catalog.getDistributors();

  if (distributors.length === 0) {
    await ctx.reply(
      '\uD83D\uDE14 \u0412 \u0434\u0430\u043d\u043d\u044b\u0439 \u043c\u043e\u043c\u0435\u043d\u0442 \u043d\u0435\u0442 \u0434\u043e\u0441\u0442\u0443\u043f\u043d\u044b\u0445 \u0434\u0438\u0441\u0442\u0440\u0438\u0431\u044c\u044e\u0442\u043e\u0440\u043e\u0432. \u041f\u043e\u043f\u0440\u043e\u0431\u0443\u0439\u0442\u0435 \u043f\u043e\u0437\u0436\u0435.',
    );
    return;
  }

  setDraft(tgId, { step: 'select_distributor' });

  await ctx.reply(
    '\uD83C\uDFE2 <b>\u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u0434\u0438\u0441\u0442\u0440\u0438\u0431\u044c\u044e\u0442\u043e\u0440\u0430:</b>',
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...distributors.map((d) => [
            { text: `\uD83C\uDFE2 ${d.name}`, callback_data: `dist:${d.id}` },
          ]),
          [{ text: '\u274C \u041e\u0442\u043c\u0435\u043d\u0430', callback_data: 'of:cancel' }],
        ],
      },
    },
  );
}

// ---------------------------------------------------------------------------
// Callback router (called from base.handlers.ts)
// ---------------------------------------------------------------------------
export async function handleFlowCallback(
  bot: Telegraf<Context>,
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  // --- Checkout sub-flow (ck:*) ---
  if (isCheckoutCallback(data)) {
    return handleCheckoutCallback(bot, ctx, data, db);
  }

  // --- Cancel the whole flow ---
  if (data === `${CB_FLOW}:cancel`) {
    clearDraft(tgId);
    await ctx.answerCbQuery();
    await ctx.reply('\u274C \u0414\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u043e\u0442\u043c\u0435\u043d\u0435\u043d\u043e.');
    return true;
  }

  // --- Back to distributor list ---
  if (data === `${CB_FLOW}:start`) {
    clearDraft(tgId);
    await ctx.answerCbQuery();
    await startOrderFlow(ctx, db);
    return true;
  }

  // --- Multi-level catalog navigation (dist: / cat: / sub: / br: / prod:) ---
  if (isCatalogCallback(data)) {
    return handleCatalogCallback(ctx, data, db);
  }

  return false;
}

// ---------------------------------------------------------------------------
// Free-text handler  handles the enter_qty step
// ---------------------------------------------------------------------------
export async function handleFlowText(
  _bot: Telegraf<Context>,
  ctx: Context,
  text: string,
  db: Database.Database,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  const draft = getDraft(tgId);
  if (!draft) return false;

  if (draft.step !== 'enter_qty') return false;

  const qty = parseInt(text.trim(), 10);
  if (!Number.isInteger(qty) || qty <= 0) {
    await ctx.reply('\u26A0\uFE0F \u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0446\u0435\u043b\u043e\u0435 \u043f\u043e\u043b\u043e\u0436\u0438\u0442\u0435\u043b\u044c\u043d\u043e\u0435 \u0447\u0438\u0441\u043b\u043e.');
    return true;
  }

  const minQty = draft.productMinQty ?? 1;
  if (qty < minQty) {
    await ctx.reply(
      `\u26A0\uFE0F \u041C\u0438\u043D\u0438\u043c\u0430\u043b\u044c\u043d\u043e\u0435 \u043a\u043e\u043b\u0438\u0447\u0435\u0441\u0442\u0432\u043e \u0434\u043b\u044f \u044d\u0442\u043e\u0433\u043e \u0442\u043e\u0432\u0430\u0440\u0430: ${minQty}.`,
    );
    return true;
  }

  // Resolve internal user id
  const usersRepo = new UsersRepository(db);
  const user = usersRepo.findByTgId(tgId);
  if (!user) {
    await ctx.reply('\u26A0\uFE0F \u041F\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d. \u041D\u0430\u0447\u043d\u0438\u0442\u0435 \u0441 /start.');
    return true;
  }
  // Guard: check that the product is still available
  const catalog = new CatalogService(db);
  const product = catalog.getProductById(draft.productId!);
  if (!product || product.stock_status === 'out_of_stock') {
    await ctx.reply('❌ К сожалению, этот товар закончился. Выберите другой товар.');
    return true;
  }
  // Add item to cart
  const cartRepo = new CartRepository(db);
  cartRepo.addItem(user.id, draft.productId!, qty);

  // Count distinct items in cart for display
  const cartItems = cartRepo.getItems(user.id);
  const itemCount = cartItems.length;

  draft.step = 'added_to_cart';
  setDraft(tgId, draft);

  const countLabel = declensionCount(itemCount, ['\u043f\u043e\u0437\u0438\u0446\u0438\u044f', '\u043f\u043e\u0437\u0438\u0446\u0438\u0438', '\u043f\u043e\u0437\u0438\u0446\u0438\u0439']);

  await ctx.reply(
    `\u2705 <b>\u0422\u043e\u0432\u0430\u0440 \u0434\u043e\u0431\u0430\u0432\u043b\u0435\u043d \u0432 \u043a\u043e\u0440\u0437\u0438\u043d\u0443 (${itemCount} ${countLabel})</b>`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '\uD83D\uDED2 \u041A\u0443\u043F\u0438\u0442\u044C \u0441\u0440\u0430\u0437\u0443', callback_data: 'cart:checkout' }],
          [{ text: '\uD83D\uDECD \u041F\u0440\u043e\u0434\u043e\u043b\u0436\u0438\u0442\u044c \u043f\u043e\u043a\u0443\u043f\u043a\u0438', callback_data: 'of:start' }],
          [{ text: '\uD83D\uDED2 \u041F\u0435\u0440\u0435\u0439\u0442\u0438 \u0432 \u043a\u043e\u0440\u0437\u0438\u043d\u0443', callback_data: 'cart:view' }],
          [{ text: '\u274C \u041E\u0442\u043c\u0435\u043d\u0430', callback_data: 'of:cancel' }],
        ],
      },
    },
  );
  return true;
}

// ---------------------------------------------------------------------------
// Russian numeral declension helper
// ---------------------------------------------------------------------------
function declensionCount(n: number, forms: [string, string, string]): string {
  const mod10  = n % 10;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 14) return forms[2];
  if (mod10 === 1) return forms[0];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
}
