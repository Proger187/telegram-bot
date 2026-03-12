import Database from 'better-sqlite3';

export type DistributorEntity = {
  id: number;
  name: string;
  description: string | null;
  commission_percent: number;
  is_active: number;
  admin_chat_id: string | null;
  created_at: string;
  updated_at: string;
};

const COLS = 'id, name, description, commission_percent, is_active, admin_chat_id, created_at, updated_at';

export class DistributorsRepository {
  constructor(private readonly db: Database.Database) {}

  listActive(): DistributorEntity[] {
    return this.db
      .prepare(`SELECT ${COLS} FROM distributors WHERE is_active = 1 ORDER BY name`)
      .all() as DistributorEntity[];
  }

  findById(id: number): DistributorEntity | null {
    const row = this.db
      .prepare(`SELECT ${COLS} FROM distributors WHERE id = ? LIMIT 1`)
      .get(id) as DistributorEntity | undefined;
    return row ?? null;
  }
}
