import Database from 'better-sqlite3';

export function createSqliteConnection(dbPath: string): Database.Database {
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  return db;
}

export function closeSqliteConnection(db: Database.Database): void {
  db.close();
}

