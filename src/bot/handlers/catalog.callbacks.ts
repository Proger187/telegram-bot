import { Context } from 'telegraf';
import Database from 'better-sqlite3';
import { CatalogService, ProductEntity } from '../../services/catalog.service';
import { getDraft, setDraft, OrderDraft } from '../flows/order-draft';
import { UsersRepository } from '../../db/repositories/users.repository';
import { FavoritesRepository } from '../../db/repositories/favorites.repository';

// ---------------------------------------------------------------------------
// Callback-data prefixes
// ---------------------------------------------------------------------------
const CB_DIST = 'dist'; // dist:<id>
const CB_CAT  = 'cat';  // cat:<id>
const CB_SUB  = 'sub';  // sub:<id>
const CB_BR   = 'br';   // br:<id>  (br:0 = all brands)
const CB_PROD = 'prod'; // prod:<id> | prod:back | prod:add:<id>

export function isCatalogCallback(data: string): boolean {
  return (
    data.startsWith(`${CB_DIST}:`) ||
    data.startsWith(`${CB_CAT}:`) ||
    data.startsWith(`${CB_SUB}:`) ||
    data.startsWith(`${CB_BR}:`) ||
    data.startsWith(`${CB_PROD}:`)
  );
}

// ---------------------------------------------------------------------------
// Stock status labels
// ---------------------------------------------------------------------------
const STOCK_LABELS: Record<string, string> = {
  in_stock:     'V Nalichii',
  on_order:     'Pod Zakaz',
  out_of_stock: 'Net v Nalichii',
};

function stockLabel(status: string): string {
  if (status === 'in_stock')     return '\u2705 \u0412 \u043d\u0430\u043b\u0438\u0447\u0438\u0438';
  if (status === 'on_order')     return '\u{1F550} \u041f\u043e\u0434 \u0437\u0430\u043a\u0430\u0437';
  if (status === 'out_of_stock') return '\u274C \u041d\u0435\u0442 \u0432 \u043d\u0430\u043b\u0438\u0447\u0438\u0438';
  return status;
}

// ---------------------------------------------------------------------------
// Product card formatter
// ---------------------------------------------------------------------------
export function formatProductCard(
  product: ProductEntity,
  brandName?: string | null,
  categoryName?: string | null,
): string {
  const lines: string[] = [`<b>${product.name}</b>`];
  if (brandName)               lines.push(`\uD83C\uDFF7 \u0411\u0440\u0435\u043d\u0434: ${brandName}`);
  if (categoryName)            lines.push(`\uD83D\uDCC1 \u041a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044f: ${categoryName}`);
  if (product.volume)          lines.push(`\uD83C\uDF76 \u041e\u0431\u044a\u0451\u043c: ${product.volume}`);
  if (product.weight)          lines.push(`\u2696\uFE0F \u0412\u0435\u0441: ${product.weight}`);
  if (product.alcohol_content) lines.push(`\uD83D\uDD22 \u041a\u0440\u0435\u043f\u043e\u0441\u0442\u044c: ${product.alcohol_content}`);
  if (product.pack_size)       lines.push(`\uD83D\uDCE6 \u0412 \u0443\u043f\u0430\u043a\u043e\u0432\u043a\u0435: ${product.pack_size} \u0448\u0442.`);
  if (product.country_of_origin) lines.push(`\uD83C\uDF0D \u0421\u0442\u0440\u0430\u043d\u0430: ${product.country_of_origin}`);
  lines.push('');
  if (product.pack_size && product.pack_size > 1) {
    const packTotal = product.unit_price * product.pack_size;
    lines.push(`\uD83D\uDCB0 \u0426\u0435\u043d\u0430: <b>${product.unit_price.toFixed(2)} \u0441\u043e\u043c/\u0448\u0442</b> \u00B7 \u043f\u0430\u0447\u043a\u0430 <b>${product.pack_size} \u0448\u0442.</b> = <b>${packTotal.toFixed(2)} \u0441\u043e\u043c</b>`);
    lines.push(`\uD83D\uDCCA \u041C\u0438\u043D. \u0437\u0430\u043a\u0430\u0437: 1 \u043f\u0430\u0447\u043a\u0430 (<b>${product.pack_size} \u0448\u0442.</b>)`);
  } else {
    lines.push(`\uD83D\uDCB0 \u0426\u0435\u043d\u0430: <b>${product.unit_price.toFixed(2)} \u0441\u043e\u043c/\u0448\u0442</b>`);
    lines.push(`\uD83D\uDCCA \u041C\u0438\u043D. \u0437\u0430\u043a\u0430\u0437: <b>${product.min_order_qty} \u0448\u0442.</b>`);
  }
  lines.push(stockLabel(product.stock_status));
  if (product.barcode)     lines.push(`\uD83D\uDCDD \u0428\u0442\u0440\u0438\u0445\u043a\u043e\u0434: ${product.barcode}`);
  if (product.description) lines.push(`\nℹ ${product.description}`);
  if (product.taste)        lines.push(`👅 Вкус: ${product.taste}`);
  if (product.color)        lines.push(`🎨 Цвет: ${product.color}`);
  if (product.expiry_days)  lines.push(`📅 Срок годности: ${product.expiry_days} дн.`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Helper: try editMessageText, fall back to reply
// ---------------------------------------------------------------------------
async function editOrReply(
  ctx: Context,
  text: string,
  extra: Record<string, unknown>,
): Promise<void> {
  try {
    await ctx.editMessageText(text, extra as any);
  } catch {
    await ctx.reply(text, extra as any);
  }
}

// ---------------------------------------------------------------------------
// Helper: show product list for a subcategory (and optional brand filter)
// ---------------------------------------------------------------------------
async function showProductList(
  ctx: Context,
  subcategoryId: number,
  brandId: number | undefined,
  catalog: CatalogService,
  draft: OrderDraft,
  backCb: string,
): Promise<boolean> {
  const products = catalog.getProducts(subcategoryId, brandId);

  if (products.length === 0) {
    await editOrReply(
      ctx,
      '\uD83D\uDE14 \u0412 \u044d\u0442\u043e\u0439 \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0438 \u043f\u043e\u043a\u0430 \u043d\u0435\u0442 \u0442\u043e\u0432\u0430\u0440\u043e\u0432.',
      { reply_markup: { inline_keyboard: [[{ text: '\u25C4 \u041d\u0430\u0437\u0430\u0434', callback_data: backCb }]] } },
    );
    return true;
  }

  const keyboard = {
    inline_keyboard: [
      ...products.map((p) => [
        {
          text: `${p.name} \u2014 ${p.unit_price.toFixed(2)} \u0441\u043e\u043c`,
          callback_data: `prod:${p.id}`,
        },
      ]),
      [{ text: '\u25C4 \u041d\u0430\u0437\u0430\u0434', callback_data: backCb }],
    ],
  };

  const title = draft.subcategoryName ?? draft.categoryName ?? '\u0422\u043e\u0432\u0430\u0440\u044b';
  const brandLabel = draft.brandName ? ` \u00B7 ${draft.brandName}` : '';

  await editOrReply(
    ctx,
    `${title}${brandLabel}\n\n\uD83D\uDCE6 \u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u0442\u043e\u0432\u0430\u0440:`,
    { parse_mode: 'HTML', reply_markup: keyboard },
  );
  return true;
}

// ---------------------------------------------------------------------------
// Main callback router
// ---------------------------------------------------------------------------
export async function handleCatalogCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  const catalog = new CatalogService(db);
  const draft = getDraft(tgId) ?? ({ step: 'select_distributor' } as OrderDraft);

  await ctx.answerCbQuery().catch(() => {});

  // ---- dist:<id>  show categories for distributor -----------------------
  if (data.startsWith(`${CB_DIST}:`)) {
    const distId = parseInt(data.slice(CB_DIST.length + 1), 10);
    const distributor = catalog.getDistributors().find((d) => d.id === distId);
    if (!distributor) { await ctx.reply('\u274C \u0414\u0438\u0441\u0442\u0440\u0438\u0431\u044c\u044e\u0442\u043e\u0440 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d.'); return true; }

    const categories = catalog.getCategories(distId);
    if (categories.length === 0) {
      await ctx.reply('\uD83D\uDE14 \u0423 \u044d\u0442\u043e\u0433\u043e \u0434\u0438\u0441\u0442\u0440\u0438\u0431\u044c\u044e\u0442\u043e\u0440\u0430 \u043f\u043e\u043a\u0430 \u043d\u0435\u0442 \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0439.');
      return true;
    }

    setDraft(tgId, {
      ...draft,
      step: 'select_category',
      distributorId: distId,
      distributorName: distributor.name,
      categoryId: undefined,
      subcategoryId: undefined,
      brandId: undefined,
      productId: undefined,
    });

    const keyboard = {
      inline_keyboard: [
        ...categories.map((c) => [{ text: c.name, callback_data: `cat:${c.id}` }]),
        [{ text: '\u25C4 \u041d\u0430\u0437\u0430\u0434', callback_data: 'of:start' }],
      ],
    };

    await editOrReply(
      ctx,
      `\uD83C\uDFE2 <b>${distributor.name}</b>\n\n\uD83D\uDCC1 \u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044e:`,
      { parse_mode: 'HTML', reply_markup: keyboard },
    );
    return true;
  }

  // ---- cat:<id>  show subcategories for category -------------------------
  if (data.startsWith(`${CB_CAT}:`)) {
    const catId = parseInt(data.slice(CB_CAT.length + 1), 10);
    const categories = draft.distributorId ? catalog.getCategories(draft.distributorId) : [];
    const category = categories.find((c) => c.id === catId);
    if (!category) { await ctx.reply('\u274C \u041a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044f \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d\u0430.'); return true; }

    const subcategories = catalog.getSubcategories(catId);
    if (subcategories.length === 0) {
      await ctx.reply('\uD83D\uDE14 \u0412 \u044d\u0442\u043e\u0439 \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0438 \u043f\u043e\u043a\u0430 \u043d\u0435\u0442 \u043f\u043e\u0434\u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0439.');
      return true;
    }

    setDraft(tgId, {
      ...draft,
      step: 'select_subcategory',
      categoryId: catId,
      categoryName: category.name,
      subcategoryId: undefined,
      brandId: undefined,
      productId: undefined,
    });

    const backCb = draft.distributorId ? `dist:${draft.distributorId}` : 'of:start';
    const keyboard = {
      inline_keyboard: [
        ...subcategories.map((s) => [{ text: s.name, callback_data: `sub:${s.id}` }]),
        [{ text: '\u25C4 \u041d\u0430\u0437\u0430\u0434', callback_data: backCb }],
      ],
    };

    const header = draft.distributorName
      ? `\uD83C\uDFE2 ${draft.distributorName} \u203A ${category.name}`
      : category.name;

    await editOrReply(
      ctx,
      `${header}\n\n\uD83D\uDCC2 \u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u043f\u043e\u0434\u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044e:`,
      { parse_mode: 'HTML', reply_markup: keyboard },
    );
    return true;
  }

  // ---- sub:<id>  show brands or products ---------------------------------
  if (data.startsWith(`${CB_SUB}:`)) {
    const subId = parseInt(data.slice(CB_SUB.length + 1), 10);
    const subs = draft.categoryId ? catalog.getSubcategories(draft.categoryId) : [];
    const subcategory = subs.find((s) => s.id === subId);

    const updatedDraft: OrderDraft = {
      ...draft,
      step: 'select_brand',
      subcategoryId: subId,
      subcategoryName: subcategory?.name,
      brandId: undefined,
      brandName: undefined,
      productId: undefined,
    };
    setDraft(tgId, updatedDraft);

    const brands = catalog.getBrands(subId);
    const backCb = draft.categoryId ? `cat:${draft.categoryId}` : 'of:start';

    if (brands.length > 0) {
      const keyboard = {
        inline_keyboard: [
          ...brands.map((b) => [{ text: b.name, callback_data: `br:${b.id}` }]),
          [{ text: '\uD83D\uDD0D \u0412\u0441\u0435 \u0431\u0440\u0435\u043d\u0434\u044b', callback_data: 'br:0' }],
          [{ text: '\u25C4 \u041d\u0430\u0437\u0430\u0434', callback_data: backCb }],
        ],
      };
      await editOrReply(
        ctx,
        `${subcategory?.name ?? '\u041f\u043e\u0434\u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044f'}\n\n\uD83C\uDFF7 \u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u0431\u0440\u0435\u043d\u0434:`,
        { parse_mode: 'HTML', reply_markup: keyboard },
      );
    } else {
      await showProductList(ctx, subId, undefined, catalog, updatedDraft, backCb);
    }
    return true;
  }

  // ---- br:<id>  show products for brand (br:0 = all) --------------------
  if (data.startsWith(`${CB_BR}:`)) {
    const brId = parseInt(data.slice(CB_BR.length + 1), 10);
    const isAll = brId === 0;
    let brandName: string | null = null;
    if (!isAll && draft.subcategoryId) {
      const brands = catalog.getBrands(draft.subcategoryId);
      brandName = brands.find((b) => b.id === brId)?.name ?? null;
    }

    const updatedDraft: OrderDraft = {
      ...draft,
      step: 'select_product',
      brandId: isAll ? null : brId,
      brandName: isAll ? null : brandName,
      productId: undefined,
    };
    setDraft(tgId, updatedDraft);

    const backCb = draft.subcategoryId ? `sub:${draft.subcategoryId}` : 'of:start';
    return showProductList(
      ctx,
      draft.subcategoryId ?? 0,
      isAll ? undefined : brId,
      catalog,
      updatedDraft,
      backCb,
    );
  }

  // ---- prod:back  return to product list ---------------------------------
  if (data === 'prod:back') {
    const updatedDraft: OrderDraft = { ...draft, step: 'select_product', productId: undefined };
    setDraft(tgId, updatedDraft);
    const backCb = draft.subcategoryId ? `sub:${draft.subcategoryId}` : 'of:start';
    const brandId = draft.brandId != null ? draft.brandId : undefined;
    return showProductList(ctx, draft.subcategoryId ?? 0, brandId, catalog, updatedDraft, backCb);
  }

  // ---- prod:add:<id>  begin qty entry ------------------------------------
  if (data.startsWith('prod:add:')) {
    const prodId = parseInt(data.slice('prod:add:'.length), 10);
    const product = catalog.getProductById(prodId);
    if (!product) { await ctx.reply('\u274C \u0422\u043e\u0432\u0430\u0440 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d.'); return true; }

    if (product.stock_status === 'out_of_stock') {
      await ctx.reply('\u274C \u042d\u0442\u043e\u0442 \u0442\u043e\u0432\u0430\u0440 \u043d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u0435\u043d (\u043d\u0435\u0442 \u0432 \u043d\u0430\u043b\u0438\u0447\u0438\u0438).');
      return true;
    }

    setDraft(tgId, {
      ...draft,
      step: 'enter_qty',
      productId: prodId,
      productName: product.name,
      productMinQty: product.min_order_qty,
    });

    await ctx.reply(
      `\uD83D\uDCE6 <b>${product.name}</b>\n\n\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043a\u043e\u043b\u0438\u0447\u0435\u0441\u0442\u0432\u043e (\u043c\u0438\u043d. ${product.min_order_qty}):`,
      { parse_mode: 'HTML' },
    );
    return true;
  }

  // ---- prod:<id>  show product card --------------------------------------
  if (data.startsWith(`${CB_PROD}:`)) {
    const prodId = parseInt(data.slice(CB_PROD.length + 1), 10);
    const product = catalog.getProductById(prodId);
    if (!product) { await ctx.reply('\u274C \u0422\u043e\u0432\u0430\u0440 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d.'); return true; }

    setDraft(tgId, {
      ...draft,
      step: 'view_product',
      productId: prodId,
      productName: product.name,
      productMinQty: product.min_order_qty,
      productImageUrl: product.image_url,
    });

    const cardText = formatProductCard(product, draft.brandName, draft.categoryName);

    const user = new UsersRepository(db).findByTgId(tgId);
    const isFav = user ? new FavoritesRepository(db).isFavorite(user.id, prodId) : false;
    const favRow = isFav
      ? [
          { text: '✅ В избранном', callback_data: 'fav:noop' },
          { text: '❌ Убрать', callback_data: `fav:rm:${prodId}` },
        ]
      : [{ text: '⭐ В избранное', callback_data: `fav:add:${prodId}` }];

    const keyboard = {
      inline_keyboard: [
        [
          { text: '\u2795 \u0412 \u043a\u043e\u0440\u0437\u0438\u043d\u0443', callback_data: `prod:add:${prodId}` },
          { text: '\u25C4 \u041d\u0430\u0437\u0430\u0434', callback_data: 'prod:back' },
        ],
        favRow,
      ],
    };

    const images = product.images && product.images.length > 0
      ? product.images
      : (product.image_url ? [product.image_url] : []);

    if (images.length === 0) {
      await ctx.reply(cardText, { parse_mode: 'HTML', reply_markup: keyboard });
    } else if (images.length === 1) {
      try {
        await ctx.replyWithPhoto(images[0], {
          caption: cardText,
          parse_mode: 'HTML',
          reply_markup: keyboard,
        });
      } catch {
        await ctx.reply(cardText, { parse_mode: 'HTML', reply_markup: keyboard });
      }
    } else {
      await ctx.replyWithMediaGroup(
        images.slice(0, 3).map((fileId, i) => ({
          type: 'photo' as const,
          media: fileId,
          ...(i === 0 ? { caption: product.name, parse_mode: 'HTML' as const } : {}),
        })),
      );
      await ctx.reply(cardText, { parse_mode: 'HTML', reply_markup: keyboard });
    }
    return true;
  }

  return false;
}