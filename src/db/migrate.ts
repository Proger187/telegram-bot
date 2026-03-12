import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const MIGRATION_FILE_PATTERN = /^\d+_.+\.sql$/;

function ensureMigrationsTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function getAppliedVersions(db: Database.Database): Set<string> {
  const rows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version')
    .all() as Array<{ version: string }>;

  return new Set(rows.map((row) => row.version));
}

function getMigrationFiles(migrationsDir: string): string[] {
  if (!fs.existsSync(migrationsDir)) {
    return [];
  }

  return fs
    .readdirSync(migrationsDir)
    .filter((fileName) => MIGRATION_FILE_PATTERN.test(fileName))
    .sort((a, b) => a.localeCompare(b));
}

export function applyMigrations(db: Database.Database, migrationsDir: string): string[] {
  ensureMigrationsTable(db);

  const appliedVersions = getAppliedVersions(db);
  const migrationFiles = getMigrationFiles(migrationsDir);
  const newlyApplied: string[] = [];

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, applied_at) VALUES (?, CURRENT_TIMESTAMP)',
  );

  for (const fileName of migrationFiles) {
    if (appliedVersions.has(fileName)) {
      continue;
    }

    const filePath = path.join(migrationsDir, fileName);
    const sql = fs.readFileSync(filePath, 'utf8');

    const transaction = db.transaction(() => {
      db.exec(sql);
      insertMigration.run(fileName);
    });

    transaction();
    newlyApplied.push(fileName);
  }

  return newlyApplied;
}
