import Database from 'better-sqlite3';

export type Manager = {
  id: number;
  tg_id: string;
  full_name: string | null;
  phone: string | null;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
};

export class ManagersRepository {
  constructor(private readonly db: Database.Database) {}

  upsert(tgId: string, fullName: string | null, phone: string | null): void {
    this.db.prepare(`
      INSERT INTO managers (tg_id, full_name, phone, status)
      VALUES (?, ?, ?, 'pending')
      ON CONFLICT(tg_id) DO UPDATE SET
        full_name = excluded.full_name,
        phone     = excluded.phone
    `).run(tgId, fullName, phone);
  }

  findByTgId(tgId: string): Manager | undefined {
    return this.db.prepare('SELECT * FROM managers WHERE tg_id = ?').get(tgId) as Manager | undefined;
  }

  setStatus(tgId: string, status: 'approved' | 'rejected'): void {
    this.db.prepare('UPDATE managers SET status = ? WHERE tg_id = ?').run(status, tgId);
  }

  listPending(): Manager[] {
    return this.db.prepare("SELECT * FROM managers WHERE status = 'pending' ORDER BY created_at").all() as Manager[];
  }

  listApproved(): Manager[] {
    return this.db.prepare("SELECT * FROM managers WHERE status = 'approved'").all() as Manager[];
  }
}
