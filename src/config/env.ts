import 'dotenv/config';

export type AppConfig = {
  BOT_TOKEN: string;
  DB_PATH: string;
  ADMIN_TG_ID: string | undefined;
  SUPPORT_CONTACT: string | undefined;
  SUPPORT_CONTACT_2: string | undefined;
  HOTLINE_CONTACT: string | undefined;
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
  SUPPORT_CONTACT_2: process.env['SUPPORT_CONTACT_2'],
  HOTLINE_CONTACT: process.env['HOTLINE_CONTACT'],
};
