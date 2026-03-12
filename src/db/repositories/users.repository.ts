import Database from 'better-sqlite3';

export type UserRole = 'shop_owner' | 'distributor_manager' | 'admin';

export type UserEntity = {
  id: number;
  tg_id: string;
  username: string | null;
  role: UserRole | null;
  full_name: string | null;
  created_at: string;
  updated_at: string;
};

export type TelegramUserInput = {
  id: number | string;
  username?: string | null;
};

const SELECT_COLS =
  'id, tg_id, username, role, full_name, created_at, updated_at';

export class UsersRepository {
  constructor(private readonly db: Database.Database) {}

  findByTgId(tgId: number | string): UserEntity | null {
    const stmt = this.db.prepare(
      `SELECT ${SELECT_COLS} FROM users WHERE tg_id = ? LIMIT 1`,
    );
    return (stmt.get(String(tgId)) as UserEntity | undefined) ?? null;
  }

  findById(id: number): UserEntity | null {
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('id must be a positive integer.');
    }
    const stmt = this.db.prepare(
      `SELECT ${SELECT_COLS} FROM users WHERE id = ? LIMIT 1`,
    );
    return (stmt.get(id) as UserEntity | undefined) ?? null;
  }

  upsertFromTelegram(tgUser: TelegramUserInput): UserEntity {
    const tgId = String(tgUser.id);
    this.db
      .prepare(
        `INSERT INTO users (tg_id, username)
         VALUES (@tg_id, @username)
         ON CONFLICT(tg_id) DO UPDATE SET
           username   = excluded.username,
           updated_at = CURRENT_TIMESTAMP`,
      )
      .run({ tg_id: tgId, username: tgUser.username ?? null });

    const saved = this.findByTgId(tgId);
    if (!saved) throw new Error('Failed to upsert user.');
    return saved;
  }

  setRole(tgId: number | string, role: UserRole): void {
    this.db
      .prepare(
        'UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE tg_id = ?',
      )
      .run(role, String(tgId));
  }

  setFullName(userId: number, fullName: string): void {
    this.db
      .prepare(
        'UPDATE users SET full_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      )
      .run(fullName, userId);
  }
}
