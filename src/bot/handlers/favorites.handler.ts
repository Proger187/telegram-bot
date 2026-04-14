import { Context } from 'telegraf';
import Database from 'better-sqlite3';
import { FavoritesRepository } from '../../db/repositories/favorites.repository';
import { UsersRepository } from '../../db/repositories/users.repository';
import { CatalogService } from '../../services/catalog.service';
import { formatProductCard, inputPhoto } from './catalog.callbacks';

// ---------------------------------------------------------------------------
// Callback helpers
// ---------------------------------------------------------------------------

export function isFavoriteCallback(data: string): boolean {
  return data.startsWith('fav:');
}

// ---------------------------------------------------------------------------
// Inline-button handler: fav:add:<prodId> | fav:rm:<prodId> | fav:noop
// ---------------------------------------------------------------------------
export async function handleFavoriteCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<void> {
  await ctx.answerCbQuery();

  if (data === 'fav:noop') return;

  const tgId = ctx.from?.id;
  if (!tgId) return;

  const usersRepo = new UsersRepository(db);
  const user = usersRepo.findByTgId(tgId);
  if (!user) {
    await ctx.reply('⚠️ Пользователь не найден. Начните с /start.');
    return;
  }

  const favRepo = new FavoritesRepository(db);

  if (data.startsWith('fav:add:')) {
    const prodId = parseInt(data.slice('fav:add:'.length), 10);
    if (!Number.isInteger(prodId)) return;
    favRepo.add(user.id, prodId);
    await ctx.reply('⭐ Товар добавлен в избранное!\nОткройте «⭐ Избранное» из главного меню для быстрого доступа.');
    return;
  }

  if (data.startsWith('fav:rm:')) {
    const prodId = parseInt(data.slice('fav:rm:'.length), 10);
    if (!Number.isInteger(prodId)) return;
    favRepo.remove(user.id, prodId);
    await ctx.reply('🗑 Товар убран из избранного.');
    return;
  }
}

// ---------------------------------------------------------------------------
// Menu entry: ⭐ Избранное — list view
// ---------------------------------------------------------------------------
export async function handleFavorites(
  ctx: Context,
  db: Database.Database,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const usersRepo = new UsersRepository(db);
  const user = usersRepo.findByTgId(tgId);
  if (!user) {
    await ctx.reply('⚠️ Пользователь не найден. Начните с /start.');
    return;
  }

  const favRepo = new FavoritesRepository(db);
  const items = favRepo.list(user.id);

  const HEADER = '⭐ <b>Избранное</b>\n\nЗдесь хранятся товары, которые вы добавили в избранное — для быстрого\nповторного заказа без поиска по каталогу.';

  if (items.length === 0) {
    await ctx.reply(
      `${HEADER}\n\nУ вас пока нет избранных товаров.\nНажмите ⭐ В избранное на карточке товара, чтобы добавить.`,
      { parse_mode: 'HTML' },
    );
    return;
  }

  await ctx.reply(HEADER, { parse_mode: 'HTML' });

  const catalog = new CatalogService(db);

  for (const fav of items) {
    const product = catalog.getProductById(fav.product_id);
    if (!product) continue;

    const cardText = formatProductCard(product, undefined);
    const keyboard = {
      inline_keyboard: [
        [
          { text: '➕ В корзину', callback_data: `prod:add:${fav.product_id}` },
          { text: '❌ Убрать из избранного', callback_data: `fav:rm:${fav.product_id}` },
        ],
      ],
    };

    if (product.image_url) {
      try {
        await ctx.replyWithPhoto(inputPhoto(product.image_url), {
          caption: cardText,
          parse_mode: 'HTML',
          reply_markup: keyboard,
        });
        continue;
      } catch {
        // fall through to text
      }
    }
    await ctx.reply(cardText, { parse_mode: 'HTML', reply_markup: keyboard });
  }
}
