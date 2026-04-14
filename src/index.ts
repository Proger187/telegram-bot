import fs from 'node:fs';
import path from 'node:path';
import { config } from './config/env';
import { applyMigrations } from './db/migrate';
import { createSqliteConnection } from './db/sqlite';
import { buildBot } from './bot/bot';
import { log } from './utils/logger';
import { ensureSheetHeaders } from './services/google-sheets.service';

function ensureDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function resolveMigrationsDir(): string {
  // Works both for `tsx watch src/index.ts` (rootDir=src) and `node dist/index.js`
  const base = path.dirname(__filename);
  const candidates = [
    path.join(base, 'db', 'migrations'),          // dist/db/migrations
    path.join(base, '..', 'src', 'db', 'migrations'), // running from dist/, source at src/
    path.join(process.cwd(), 'src', 'db', 'migrations'),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }

  // fallback — will be caught by applyMigrations gracefully
  return candidates[0];
}

async function bootstrap(): Promise<void> {
  // 1. Ensure data directory exists
  ensureDir(config.DB_PATH);

  // 2. Open SQLite and apply pending migrations
  const db = createSqliteConnection(config.DB_PATH);
  const migrationsDir = resolveMigrationsDir();

  const applied = applyMigrations(db, migrationsDir);

  if (applied.length > 0) {
    log.info('Migrations applied:', applied.join(', '));
  } else {
    log.info('Migrations up to date.');
  }

  // 3. Build and launch bot
  const bot = buildBot(db);

  await bot.launch({ dropPendingUpdates: true });
  log.info('Bot started.');
  void ensureSheetHeaders();

  // 4. Graceful shutdown
  const shutdown = (signal: string) => async (): Promise<void> => {
    log.info(`Received ${signal}, shutting down…`);
    bot.stop(signal);
    db.close();
    process.exit(0);
  };

  process.once('SIGINT', () => { void shutdown('SIGINT')(); });
  process.once('SIGTERM', () => { void shutdown('SIGTERM')(); });
}

bootstrap().catch((err) => {
  console.error('[FATAL] Bot failed to start:', err);
  process.exit(1);
});
