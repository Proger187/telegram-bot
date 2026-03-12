import { Context } from 'telegraf';
import Database from 'better-sqlite3';
import { UsersRepository, UserRole } from '../../db/repositories/users.repository';
import { startRegistrationFlow } from '../flows/registration.flow';

export function isRoleCallback(data: string): boolean {
  return data.startsWith('role:');
}

/**
 * Handles role:shop_owner and role:distributor_manager callback buttons.
 * Saves the chosen role then routes the user to the appropriate next step.
 * Returns true when the callback was consumed.
 */
export async function handleRoleCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  await ctx.answerCbQuery();

  const role = data.slice('role:'.length) as UserRole;
  if (role !== 'shop_owner' && role !== 'distributor_manager') return false;

  new UsersRepository(db).setRole(tgId, role);

  if (role === 'shop_owner') {
    await startRegistrationFlow(ctx, db);
    return true;
  }

  // distributor_manager — pending admin approval
  await ctx.reply(
    '✅ Ваш запрос принят. Ожидайте подтверждения администратора.',
  );
  return true;
}
