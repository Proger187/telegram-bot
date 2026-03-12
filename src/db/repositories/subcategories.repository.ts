import Database from 'better-sqlite3';

export type SubcategoryEntity = {
  id: number;
  category_id: number;
  name: string;
  sort_order: number;
  is_active: number;
};

const COLS = 'id, category_id, name, sort_order, is_active';

export class SubcategoriesRepository {
  constructor(private readonly db: Database.Database) {}

  listByCategory(categoryId: number): SubcategoryEntity[] {
    return this.db
      .prepare(
        `SELECT ${COLS} FROM subcategories WHERE category_id = ? AND is_active = 1 ORDER BY sort_order, name`,
      )
      .all(categoryId) as SubcategoryEntity[];
  }

  findById(id: number): SubcategoryEntity | null {
    const row = this.db
      .prepare(`SELECT ${COLS} FROM subcategories WHERE id = ? LIMIT 1`)
      .get(id) as SubcategoryEntity | undefined;
    return row ?? null;
  }
}
