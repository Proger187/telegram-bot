import Database from 'better-sqlite3';

export type CategoryEntity = {
  id: number;
  distributor_id: number;
  name: string;
  sort_order: number;
  is_active: number;
};

const COLS = 'id, distributor_id, name, sort_order, is_active';

export class CategoriesRepository {
  constructor(private readonly db: Database.Database) {}

  listByDistributor(distributorId: number): CategoryEntity[] {
    return this.db
      .prepare(
        `SELECT ${COLS} FROM categories WHERE distributor_id = ? AND is_active = 1 ORDER BY sort_order, name`,
      )
      .all(distributorId) as CategoryEntity[];
  }

  findById(id: number): CategoryEntity | null {
    const row = this.db
      .prepare(`SELECT ${COLS} FROM categories WHERE id = ? LIMIT 1`)
      .get(id) as CategoryEntity | undefined;
    return row ?? null;
  }
}
