import Database from 'better-sqlite3';
import { UsersRepository } from '../../db/repositories/users.repository';

/**
 * Returns true if the Telegram user is considered fully registered:
 *  - Exists in the users table with a role set
 *  - If role is 'shop_owner': store_profiles.registration_complete = 1
 *  - Other roles (distributor_manager, admin) are registered as soon as they have a role
 */
export function isRegistered(tgId: number | string, db: Database.Database): boolean {
  const user = new UsersRepository(db).findByTgId(tgId);
  if (!user?.role) return false;

  if (user.role === 'shop_owner') {
    const row = db
      .prepare(
        'SELECT registration_complete FROM store_profiles WHERE user_id = ? LIMIT 1',
      )
      .get(user.id) as { registration_complete: number } | undefined;
    return row?.registration_complete === 1;
  }

  // distributor_manager and admin are registered as soon as they have a role
  return true;
}
