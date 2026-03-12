import { Context } from 'telegraf';
import { config } from '../../config/env';

/**
 * Returns true if the caller is the configured admin.
 * Use this before calling admin handlers to gate access.
 */
export function isAdmin(ctx: Context): boolean {
  if (!config.ADMIN_TG_ID) return false;
  return String(ctx.from?.id) === config.ADMIN_TG_ID;
}

/**
 * Telegraf-compatible middleware that blocks non-admins.
 * Usage: bot.use(adminGuard) or bot.command('admin', adminGuard, handler)
 */
export async function adminGuard(
  ctx: Context,
  next: () => Promise<void>,
): Promise<void> {
  if (!isAdmin(ctx)) {
    await ctx.reply('⛔ Доступ запрещён.');
    return;
  }
  await next();
}
