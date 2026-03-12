import Database from 'better-sqlite3';

export type BrandEntity = {
  id: number;
  subcategory_id: number;
  name: string;
  is_active: number;
};

const COLS = 'id, subcategory_id, name, is_active';

export class BrandsRepository {
  constructor(private readonly db: Database.Database) {}

  listBySubcategory(subcategoryId: number): BrandEntity[] {
    return this.db
      .prepare(
        `SELECT ${COLS} FROM brands WHERE subcategory_id = ? AND is_active = 1 ORDER BY name`,
      )
      .all(subcategoryId) as BrandEntity[];
  }

  findById(id: number): BrandEntity | null {
    const row = this.db
      .prepare(`SELECT ${COLS} FROM brands WHERE id = ? LIMIT 1`)
      .get(id) as BrandEntity | undefined;
    return row ?? null;
  }
}
