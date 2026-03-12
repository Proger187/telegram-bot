import { Telegraf, Context } from 'telegraf';
import Database from 'better-sqlite3';
import { registerBaseHandlers } from './handlers/base.handlers';
import { createLogger } from '../utils/logger';

const log = createLogger('bot');

export function buildBot(db: Database.Database): Telegraf<Context> {
  const token = process.env['BOT_TOKEN'];

  if (!token) {
    throw new Error('[bot] BOT_TOKEN is not set.');
  }

  const bot = new Telegraf<Context>(token);

  registerBaseHandlers(bot, db);

  // Global Telegraf error boundary — prevents the process from crashing
  // on unhandled promise rejections inside update handlers.
  bot.catch((err, ctx) => {
    log.error(`Unhandled error for update ${ctx.updateType}:`, err);
  });

  return bot;
}
