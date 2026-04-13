import Database from 'better-sqlite3';

export type SubcategoryEntity = {
  id: number;
  category_id: number;
  name: string;
  sort_order: number;
  is_active: number;
};

export class SubcategoriesRepository {
  constructor(private readonly db: Database.Database) {}

  listByCategory(categoryId: number): { id: number; name: string; sort_order: number }[] {
    return this.db
      .prepare('SELECT id, name, sort_order FROM subcategories WHERE category_id=? AND is_active=1 ORDER BY sort_order, name')
      .all(categoryId) as any[];
  }

  findById(id: number): { id: number; name: string; category_id: number } | undefined {
    return this.db.prepare('SELECT id, name, category_id FROM subcategories WHERE id=?').get(id) as any;
  }
}
