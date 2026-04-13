import 'dotenv/config';

export type AppConfig = {
  BOT_TOKEN: string;
  DB_PATH: string;
  ADMIN_TG_ID: string | undefined;
  SUPPORT_CONTACT: string | undefined;
  GOOGLE_SHEETS_ID: string | undefined;
  GOOGLE_SERVICE_ACCOUNT_EMAIL: string | undefined;
  GOOGLE_PRIVATE_KEY: string | undefined;
};

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;

  if (!value) {
    throw new Error(
      `[config] Missing required environment variable: ${name}. ` +
        `Copy .env.example to .env and fill in the values.`,
    );
  }

  return value;
}

export const config: AppConfig = {
  BOT_TOKEN: requireEnv('BOT_TOKEN'),
  DB_PATH: requireEnv('DB_PATH', './data/bot.sqlite'),
  ADMIN_TG_ID: process.env['ADMIN_TG_ID'],
  SUPPORT_CONTACT: process.env['SUPPORT_CONTACT'],
  GOOGLE_SHEETS_ID:             process.env['GOOGLE_SHEETS_ID'],
  GOOGLE_SERVICE_ACCOUNT_EMAIL: process.env['GOOGLE_SERVICE_ACCOUNT_EMAIL'],
  GOOGLE_PRIVATE_KEY:           process.env['GOOGLE_PRIVATE_KEY']?.replace(/\\n/g, '\n'),
};
