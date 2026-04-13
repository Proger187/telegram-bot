import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { UsersRepository } from '../../db/repositories/users.repository.js';
import { ManagersRepository } from '../../db/repositories/managers.repository.js';
import { startRegistrationFlow } from '../flows/registration.flow.js';
import { validatePhone } from '../../utils/validators.js';
import { notifyAdminManagerApplication } from '../../services/notifications.service.js';
import { config } from '../../config/env.js';

// ---------------------------------------------------------------------------
// Role selection keyboard
// ---------------------------------------------------------------------------
export const roleKeyboard = {
  inline_keyboard: [
    [{ text: '🏪 Я владелец магазина', callback_data: 'role:shop_owner' }],
    [{ text: '📋 Я менеджер по продажам', callback_data: 'role:manager' }],
  ],
};

// ---------------------------------------------------------------------------
// Manager onboarding FSM
// ---------------------------------------------------------------------------
type ManagerDraft = {
  step: 'mgr_name' | 'mgr_phone';
  full_name?: string;
};

const managerDrafts = new Map<number, ManagerDraft>();

export function isManagerFsmActive(tgId: number): boolean {
  return managerDrafts.has(tgId);
}

export async function handleManagerFsmText(
  ctx: Context,
  tgId: number,
  text: string,
  db: Database.Database,
  bot: Telegraf,
): Promise<boolean> {
  const draft = managerDrafts.get(tgId);
  if (!draft) return false;

  if (draft.step === 'mgr_name') {
    const name = text.trim();
    if (!name) {
      await ctx.reply('Пожалуйста, введите ваше полное имя:');
      return true;
    }
    draft.full_name = name;
    draft.step = 'mgr_phone';
    await ctx.reply('Введите ваш контактный номер телефона:');
    return true;
  }

  if (draft.step === 'mgr_phone') {
    const validation = validatePhone(text);
    if (!validation.ok) {
      await ctx.reply(`❌ ${validation.error}\n\nПожалуйста, введите корректный номер телефона:`);
      return true;
    }
    const phone = validation.normalized;
    const tgIdStr = String(tgId);
    new ManagersRepository(db).upsert(tgIdStr, draft.full_name ?? null, phone);
    managerDrafts.delete(tgId);

    if (config.ADMIN_TG_ID) {
      await notifyAdminManagerApplication(
        bot,
        tgIdStr,
        draft.full_name ?? null,
        phone,
        config.ADMIN_TG_ID,
      );
    }

    await ctx.reply('✅ Заявка отправлена!\n\nАдминистратор рассмотрит её в ближайшее время.');
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Callback router
// ---------------------------------------------------------------------------
export function isRoleCallback(data: string): boolean {
  return data.startsWith('role:');
}

export async function handleRoleCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
  bot: Telegraf,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  await ctx.answerCbQuery();

  const role = data.slice('role:'.length);

  if (role === 'shop_owner') {
    new UsersRepository(db).setRole(tgId, 'shop_owner');
    await startRegistrationFlow(ctx, db);
    return true;
  }

  if (role === 'manager') {
    new UsersRepository(db).setRole(tgId, 'manager');
    managerDrafts.set(tgId, { step: 'mgr_name' });
    await ctx.reply('Введите ваше полное имя:');
    return true;
  }

  return false;
}

