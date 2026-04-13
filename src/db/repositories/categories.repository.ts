import Database from 'better-sqlite3';

export type CategoryEntity = {
  id: number;
  name: string;
  sort_order: number;
  is_active: number;
};

export class CategoriesRepository {
  constructor(private readonly db: Database.Database) {}

  listActive(): CategoryEntity[] {
    return this.db
      .prepare('SELECT id, name, sort_order FROM categories WHERE is_active=1 ORDER BY sort_order, name')
      .all() as CategoryEntity[];
  }

  findById(id: number): { id: number; name: string } | undefined {
    return this.db.prepare('SELECT id, name FROM categories WHERE id=?').get(id) as any;
  }
}
