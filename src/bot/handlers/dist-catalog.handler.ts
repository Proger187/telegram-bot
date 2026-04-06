import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { UsersRepository } from '../../db/repositories/users.repository';
import { addProductDrafts, AddProductDraft, AddProductStep } from '../flows/add-product-draft';
import { notifyAdminNewProduct } from '../../services/notifications.service';
import { createLogger } from '../../utils/logger';

const log = createLogger('dist-catalog');

// ---------------------------------------------------------------------------
// Helper: resolve distributor_id for a distributor manager.
// Auto-heals missing distributor_managers row from approved application.
// ---------------------------------------------------------------------------
function resolveDistributorId(tgId: number, db: Database.Database): number | null {
  log.info(`[resolveDistributorId] Looking up distributor for tg_id=${tgId}`);

  // 1. Fast path — already in distributor_managers
  const dmRow = db
    .prepare('SELECT distributor_id, is_active FROM distributor_managers WHERE tg_id = ? LIMIT 1')
    .get(String(tgId)) as { distributor_id: number; is_active: number } | undefined;

  log.info(`[resolveDistributorId] distributor_managers row: ${JSON.stringify(dmRow ?? null)}`);

  if (dmRow && dmRow.is_active === 1) return dmRow.distributor_id;
  if (dmRow && dmRow.is_active !== 1) {
    log.info(`[resolveDistributorId] Row found but is_active=${dmRow.is_active} — skipping fast path`);
  }

  // 2. Self-heal: check approved application
  const app = db
    .prepare('SELECT full_name, phone, distributor_id, status FROM distributor_applications WHERE tg_id = ? LIMIT 1')
    .get(String(tgId)) as { full_name: string | null; phone: string | null; distributor_id: number | null; status: string } | undefined;

  log.info(`[resolveDistributorId] distributor_applications row: ${JSON.stringify(app ?? null)}`);

  if (!app) {
    log.info(`[resolveDistributorId] No application found — returning null`);
    return null;
  }
  if (app.status !== 'approved') {
    log.info(`[resolveDistributorId] Application status="${app.status}" (not approved) — returning null`);
    return null;
  }
  if (!app.distributor_id) {
    log.info(`[resolveDistributorId] Application approved but distributor_id=null — returning null`);
    return null;
  }

  // Check that the distributor itself is active
  const dist = db
    .prepare('SELECT id, name, is_active FROM distributors WHERE id = ? LIMIT 1')
    .get(app.distributor_id) as { id: number; name: string; is_active: number } | undefined;

  log.info(`[resolveDistributorId] distributors row: ${JSON.stringify(dist ?? null)}`);

  if (!dist) {
    log.info(`[resolveDistributorId] Distributor id=${app.distributor_id} not found in distributors table — returning null`);
    return null;
  }

  // Insert the missing distributor_managers row (self-heal)
  db.prepare(
    `INSERT OR IGNORE INTO distributor_managers (distributor_id, tg_id, full_name, phone, is_active)
     VALUES (?, ?, ?, ?, 1)`,
  ).run(app.distributor_id, String(tgId), app.full_name ?? null, app.phone ?? null);

  log.info(`[resolveDistributorId] Self-healed: inserted distributor_managers row for tg_id=${tgId} distributor_id=${app.distributor_id}`);

  return app.distributor_id;
}

export function isDistCatalogCallback(data: string): boolean {
  return data.startsWith('dist:cat:') || data.startsWith('ap:');
}

export function isAddProductFsmActive(tgId: number): boolean {
  return addProductDrafts.has(tgId);
}

// ---------------------------------------------------------------------------
// Entry point — show product list + add button
// ---------------------------------------------------------------------------
export async function handleDistCatalog(
  ctx: Context,
  db: Database.Database,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const user = new UsersRepository(db).findByTgId(tgId);
  if (user?.role !== 'distributor_manager') {
    await ctx.reply('⛔ Этот раздел доступен только менеджерам дистрибьютора.');
    return;
  }

  const distributorId = resolveDistributorId(tgId, db);
  if (!distributorId) {
    await ctx.reply('⛔ Ваш аккаунт не привязан к дистрибьютору. Обратитесь к администратору.');
    return;
  }

  const products = db
    .prepare(
      `SELECT id, name, unit_price, stock_status, is_active
       FROM products WHERE distributor_id = ? ORDER BY name LIMIT 30`,
    )
    .all(distributorId) as {
    id: number;
    name: string;
    unit_price: number;
    stock_status: string;
    is_active: number;
  }[];

  const lines = products.length
    ? products.map(
        (p) =>
          `${p.is_active ? '🟢' : '🔴'} <b>${p.name}</b> — ${p.unit_price.toFixed(2)} сом`,
      )
    : ['<i>Товаров пока нет</i>'];

  await ctx.reply(
    `📦 <b>Ваши товары</b>\n\n${lines.join('\n')}`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '➕ Новый товар', callback_data: 'dist:cat:addproduct' }]],
      },
    },
  );
}

// ---------------------------------------------------------------------------
// Callback router (dist:cat:* and ap:*)
// ---------------------------------------------------------------------------
export async function handleDistCatalogCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
  bot: Telegraf<Context>,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  // Start add-product FSM
  if (data === 'dist:cat:addproduct') {
    await ctx.answerCbQuery();
    addProductDrafts.set(tgId, { step: 'ap_name' });
    await ctx.reply('➕ <b>Новый товар</b>\n\nВведите название товара:', { parse_mode: 'HTML' });
    return true;
  }

  // Category selection
  if (data.startsWith('ap:cat:')) {
    await ctx.answerCbQuery();

    // Inline "create new category" option
    if (data === 'ap:cat:new') {
      const draft2 = addProductDrafts.get(tgId);
      if (!draft2) return false;
      draft2.step = 'ap_new_cat';
      addProductDrafts.set(tgId, draft2);
      await ctx.reply('📂 Введите название новой категории:');
      return true;
    }

    const categoryId = parseInt(data.slice('ap:cat:'.length), 10);
    if (isNaN(categoryId)) return false;
    const draft = addProductDrafts.get(tgId);
    if (!draft) return false;
    draft.category_id = categoryId;
    draft.step = 'ap_subcategory';
    addProductDrafts.set(tgId, draft);

    // Show subcategories
    const subs = db
      .prepare('SELECT id, name FROM subcategories WHERE category_id = ? AND is_active = 1 ORDER BY sort_order, name')
      .all(categoryId) as { id: number; name: string }[];

    if (subs.length === 0) {
      // No subcategories — let manager create one inline
      draft.step = 'ap_new_sub';
      addProductDrafts.set(tgId, draft);
      await ctx.reply('📂 В этой категории нет подкатегорий.\n\nВведите название первой подкатегории (или /skip для "Общее"):');
      return true;
    }

    await ctx.reply('📂 Выберите подкатегорию:', {
      reply_markup: {
        inline_keyboard: [
          ...subs.map((s) => [{ text: s.name, callback_data: `ap:sub:${s.id}` }]),
          [{ text: '➕ Новая подкатегория', callback_data: 'ap:sub:new' }],
        ],
      },
    });
    return true;
  }

  // Subcategory selection
  if (data.startsWith('ap:sub:')) {
    await ctx.answerCbQuery();

    // Inline "create new subcategory" option
    if (data === 'ap:sub:new') {
      const draft2 = addProductDrafts.get(tgId);
      if (!draft2) return false;
      draft2.step = 'ap_new_sub';
      addProductDrafts.set(tgId, draft2);
      await ctx.reply('📂 Введите название новой подкатегории (или /skip для "Общее"):');
      return true;
    }

    const subcategoryId = parseInt(data.slice('ap:sub:'.length), 10);
    if (isNaN(subcategoryId)) return false;
    const draft = addProductDrafts.get(tgId);
    if (!draft) return false;
    draft.subcategory_id = subcategoryId;
    draft.step = 'ap_photos';
    addProductDrafts.set(tgId, draft);
    await ctx.reply(
      '📷 Отправьте фото товара (до 3 штук). Когда закончите — нажмите ✅ Готово.',
      {
        reply_markup: {
          inline_keyboard: [[{ text: '✅ Готово', callback_data: 'ap:done_photos' }]],
        },
      },
    );
    return true;
  }

  // Done photos
  if (data === 'ap:done_photos') {
    await ctx.answerCbQuery();
    const draft = addProductDrafts.get(tgId);
    if (!draft || draft.step !== 'ap_photos') return false;
    await finalizeAddProduct(ctx, tgId, draft, db, bot);
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Text handler for FSM steps
// ---------------------------------------------------------------------------
export async function handleAddProductText(
  ctx: Context,
  tgId: number,
  text: string,
  db: Database.Database,
): Promise<boolean> {
  const draft = addProductDrafts.get(tgId);
  if (!draft) return false;

  const val = text.trim();

  if (draft.step === 'ap_name') {
    if (!val) { await ctx.reply('⚠️ Название не может быть пустым. Введите название товара:'); return true; }
    draft.name = val;
    draft.step = 'ap_description';
    addProductDrafts.set(tgId, draft);
    await ctx.reply('📝 Описание товара (введите текст или отправьте /skip):');
    return true;
  }

  if (draft.step === 'ap_description') {
    draft.description = val === '/skip' ? undefined : val;
    draft.step = 'ap_price';
    addProductDrafts.set(tgId, draft);
    await ctx.reply('💰 Цена за единицу (сом):');
    return true;
  }

  if (draft.step === 'ap_price') {
    const price = parseFloat(val);
    if (isNaN(price) || price < 0) {
      await ctx.reply('⚠️ Введите корректную цену (число ≥ 0):');
      return true;
    }
    draft.price = price;
    draft.step = 'ap_min_qty';
    addProductDrafts.set(tgId, draft);
    await ctx.reply('📦 Минимальный заказ (шт.):');
    return true;
  }

  if (draft.step === 'ap_min_qty') {
    const qty = parseInt(val, 10);
    if (isNaN(qty) || qty < 1) {
      await ctx.reply('⚠️ Введите целое число ≥ 1:');
      return true;
    }
    draft.min_qty = qty;
    addProductDrafts.set(tgId, draft);

    // Look up distributor_id (with self-heal)
    const distributorId = resolveDistributorId(tgId, db);

    if (!distributorId) {
      addProductDrafts.delete(tgId);
      await ctx.reply('⛔ Ваш аккаунт не привязан к дистрибьютору.');
      return true;
    }
    draft.distributor_id = distributorId;

    const cats = db
      .prepare('SELECT id, name FROM categories WHERE distributor_id = ? AND is_active = 1 ORDER BY sort_order, name')
      .all(distributorId) as { id: number; name: string }[];

    if (cats.length === 0) {
      // No categories yet — let manager create the first one inline
      draft.step = 'ap_new_cat';
      addProductDrafts.set(tgId, draft);
      await ctx.reply(
        '📂 У вашего дистрибьютора ещё нет категорий.\n\nВведите название первой категории:',
      );
      return true;
    }

    draft.step = 'ap_category';
    addProductDrafts.set(tgId, draft);

    await ctx.reply('🗂 Выберите категорию:', {
      reply_markup: {
        inline_keyboard: [
          ...cats.map((c) => [{ text: c.name, callback_data: `ap:cat:${c.id}` }]),
          [{ text: '➕ Новая категория', callback_data: 'ap:cat:new' }],
        ],
      },
    });
    return true;
  }

  // Inline category creation
  if (draft.step === 'ap_new_cat') {
    if (!val) { await ctx.reply('⚠️ Введите название категории:'); return true; }
    const distIdForCat = draft.distributor_id ?? resolveDistributorId(tgId, db);
    if (!distIdForCat) {
      addProductDrafts.delete(tgId);
      await ctx.reply('⛔ Ваш аккаунт не привязан к дистрибьютору.');
      return true;
    }
    draft.distributor_id = distIdForCat;
    const catRes = db
      .prepare('INSERT INTO categories (distributor_id, name, sort_order, is_active) VALUES (?, ?, 0, 1)')
      .run(distIdForCat, val);
    draft.category_id = catRes.lastInsertRowid as number;
    draft.step = 'ap_new_sub';
    addProductDrafts.set(tgId, draft);
    await ctx.reply('📂 Введите название подкатегории (или /skip для "Общее"):');
    return true;
  }

  // Inline subcategory creation
  if (draft.step === 'ap_new_sub') {
    const subName = val === '/skip' ? 'Общее' : val;
    if (!subName) { await ctx.reply('⚠️ Введите название подкатегории или /skip:'); return true; }
    const subRes = db
      .prepare('INSERT INTO subcategories (category_id, name, sort_order, is_active) VALUES (?, ?, 0, 1)')
      .run(draft.category_id!, subName);
    draft.subcategory_id = subRes.lastInsertRowid as number;
    draft.step = 'ap_photos';
    addProductDrafts.set(tgId, draft);
    await ctx.reply(
      '📷 Отправьте фото товара (до 3 штук). Когда закончите — нажмите ✅ Готово.',
      {
        reply_markup: {
          inline_keyboard: [[{ text: '✅ Готово', callback_data: 'ap:done_photos' }]],
        },
      },
    );
    return true;
  }

  // Swallow unexpected text while in FSM (e.g. during ap_category, ap_subcategory, ap_photos)
  return true;
}

// ---------------------------------------------------------------------------
// Photo handler — called from base.handlers.ts bot.on('photo')
// ---------------------------------------------------------------------------
export async function handleAddProductPhoto(
  ctx: Context,
  db: Database.Database,
  bot: Telegraf<Context>,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;
  const draft = addProductDrafts.get(tgId);
  if (!draft || draft.step !== 'ap_photos') return;

  const msg = ctx.message as { photo?: { file_id: string }[] } | undefined;
  const photos = msg?.photo;
  if (!photos || photos.length === 0) return;

  const fileId = photos[photos.length - 1].file_id;
  draft.photo_file_ids = [...(draft.photo_file_ids ?? []), fileId];
  addProductDrafts.set(tgId, draft);

  if (draft.photo_file_ids.length >= 3) {
    await finalizeAddProduct(ctx, tgId, draft, db, bot);
  } else {
    await ctx.reply(
      `✅ Фото ${draft.photo_file_ids.length}/3 добавлено. Отправьте ещё или нажмите ✅ Готово.`,
      {
        reply_markup: {
          inline_keyboard: [[{ text: '✅ Готово', callback_data: 'ap:done_photos' }]],
        },
      },
    );
  }
}

// ---------------------------------------------------------------------------
// Finalize — write to DB, notify admin
// ---------------------------------------------------------------------------
export async function finalizeAddProduct(
  ctx: Context,
  tgId: number,
  draft: AddProductDraft,
  db: Database.Database,
  bot: Telegraf<Context>,
): Promise<void> {
  log.info(`[finalizeAddProduct] tg_id=${tgId} draft.distributor_id=${draft.distributor_id ?? 'null'} step=${draft.step}`);
  addProductDrafts.delete(tgId);

  // draft.distributor_id can be null if the bot restarted mid-flow (tsx watch wipes the in-memory Map).
  // Fall back to a fresh DB lookup so the product is never lost.
  const distributorId = draft.distributor_id ?? resolveDistributorId(tgId, db) ?? null;
  if (!distributorId) {
    log.error(`[finalizeAddProduct] Could not resolve distributor for tg_id=${tgId} — draft: ${JSON.stringify(draft)}`);
    await ctx.reply('⛔ Не удалось определить дистрибьютора. Попробуйте снова.');
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO products
         (distributor_id, category_id, subcategory_id, name, description,
          unit_price, min_order_qty, stock_status, is_active,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'in_stock', 0, datetime('now'), datetime('now'))`,
    )
    .run(
      distributorId,
      draft.category_id ?? null,
      draft.subcategory_id ?? null,
      draft.name ?? '',
      draft.description ?? null,
      draft.price ?? 0,
      draft.min_qty ?? 1,
    );

  const productId = result.lastInsertRowid as number;

  for (let i = 0; i < (draft.photo_file_ids?.length ?? 0); i++) {
    db.prepare(
      'INSERT INTO product_images (product_id, file_id, sort_order) VALUES (?, ?, ?)',
    ).run(productId, draft.photo_file_ids![i], i);
  }

  const distributorRow = db
    .prepare('SELECT name FROM distributors WHERE id = ? LIMIT 1')
    .get(distributorId) as { name: string } | undefined;

  const productRow = { id: productId, name: draft.name ?? '', price: draft.price ?? 0 };

  try {
    await notifyAdminNewProduct(bot, productRow, distributorRow?.name ?? '—', db);
  } catch (err) {
    log.error('Failed to notify admin of new product:', err);
  }

  await ctx.reply(
    `✅ Товар "<b>${draft.name}</b>" добавлен и отправлен на проверку администратору.`,
    { parse_mode: 'HTML' },
  );
}
