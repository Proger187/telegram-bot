import { Context, Telegraf } from 'telegraf';
import Database from 'better-sqlite3';
import { UsersRepository, UserRole } from '../../db/repositories/users.repository';
import { startRegistrationFlow } from '../flows/registration.flow';
import { notifyAdminDistributorApplication } from '../../services/notifications.service';

export function isRoleCallback(data: string): boolean {
  return data.startsWith('role:');
}

// ---------------------------------------------------------------------------
// Mini-FSM for distributor manager application
// ---------------------------------------------------------------------------
type DistAppStep =
  | 'company_name'     // new company: enter company name
  | 'personal_name'    // both paths: enter personal full name
  | 'phone'            // both paths: enter phone
  | 'distributor';     // existing path: pick distributor from list

type DistAppDraft = {
  step: DistAppStep;
  mode?: 'new_company' | 'existing';
  company_name?: string;   // entered company name (new path)
  full_name?: string;      // personal name
  distributor_id?: number;
  distributor_name?: string;
};

const distAppDrafts = new Map<number, DistAppDraft>();

export function isDistAppFsmActive(tgId: number): boolean {
  return distAppDrafts.has(tgId);
}

export function cancelDistAppFsm(tgId: number): void {
  distAppDrafts.delete(tgId);
}

export async function handleDistAppText(
  ctx: Context,
  tgId: number,
  text: string,
  db: Database.Database,
  bot: Telegraf<Context>,
): Promise<boolean> {
  const draft = distAppDrafts.get(tgId);
  if (!draft) return false;

  const val = text.trim();

  // ---- new company: step 1 — company name ----
  if (draft.step === 'company_name') {
    if (!val) { await ctx.reply('⚠️ Название компании не может быть пустым.'); return true; }
    distAppDrafts.set(tgId, { ...draft, step: 'personal_name', company_name: val });
    await ctx.reply('👤 Введите ваше ФИО:');
    return true;
  }

  // ---- both paths: personal name ----
  if (draft.step === 'personal_name') {
    if (!val) { await ctx.reply('⚠️ Введите ваше ФИО:'); return true; }
    distAppDrafts.set(tgId, { ...draft, step: 'phone', full_name: val });
    await ctx.reply('📞 Введите ваш номер телефона:');
    return true;
  }

  // ---- existing path: after distributor picked, personal name ----
  // (distributor step is handled via callback, then step becomes 'personal_name' — see above)

  // ---- both paths: phone (final step) ----
  if (draft.step === 'phone') {
    const phone = val || undefined;
    distAppDrafts.delete(tgId);

    let pendingDistributorId: number | null = draft.distributor_id ?? null;

    if (draft.mode === 'new_company' && draft.company_name) {
      // Create a pending distributor entry
      const res = db.prepare(
        `INSERT INTO distributors (name, commission_percent, is_active, created_at, updated_at)
         VALUES (?, 5.0, 0, datetime('now'), datetime('now'))`,
      ).run(draft.company_name);
      pendingDistributorId = res.lastInsertRowid as number;
    }

    db.prepare(
      `INSERT INTO distributor_applications (tg_id, full_name, company, phone, distributor_id, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', datetime('now'))
       ON CONFLICT(tg_id) DO UPDATE SET
         full_name      = excluded.full_name,
         company        = excluded.company,
         phone          = excluded.phone,
         distributor_id = excluded.distributor_id,
         status         = 'pending'`,
    ).run(
      String(tgId),
      draft.full_name ?? null,
      draft.mode === 'new_company' ? draft.company_name ?? null : draft.distributor_name ?? null,
      phone ?? null,
      pendingDistributorId,
    );

    await ctx.reply(
      '✅ <b>Заявка отправлена!</b>\n\nВаши данные переданы администратору на проверку.\nВы получите уведомление, как только заявка будет рассмотрена.',
      { parse_mode: 'HTML' },
    );

    await notifyAdminDistributorApplication(
      bot, tgId,
      {
        full_name: draft.full_name,
        company: draft.mode === 'new_company' ? draft.company_name : draft.distributor_name,
        phone,
      },
      db,
    );
    return true;
  }

  return false;
}

/**
 * Handles role:shop_owner and role:distributor_manager callback buttons.
 */
export async function handleRoleCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
  bot: Telegraf<Context>,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  await ctx.answerCbQuery();

  const role = data.slice('role:'.length) as UserRole;
  if (role !== 'shop_owner' && role !== 'distributor_manager') return false;

  new UsersRepository(db).setRole(tgId, role);

  if (role === 'shop_owner') {
    await startRegistrationFlow(ctx, db);
    return true;
  }

  // distributor_manager — show two options
  await ctx.reply(
    '🏢 <b>Регистрация как дистрибьютор</b>\n\nКак вы хотите зарегистрироваться?',
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🆕 Зарегистрировать новую компанию', callback_data: 'dist_reg:new' }],
          [{ text: '👤 Присоединиться к существующему дистрибьютору', callback_data: 'dist_reg:existing' }],
        ],
      },
    }
  );
  return true;
}

// ---------------------------------------------------------------------------
// Callback handler for dist_app:dist:<id> (distributor selection step)
// ---------------------------------------------------------------------------
export function isDistAppCallback(data: string): boolean {
  return data.startsWith('dist_app:') || data.startsWith('dist_reg:');
}

export async function handleDistAppCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
  bot: Telegraf<Context>,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  if (data === 'dist_reg:new') {
    await ctx.answerCbQuery();
    distAppDrafts.set(tgId, { step: 'company_name', mode: 'new_company' });
    await ctx.reply(
      '🆕 <b>Регистрация новой компании</b>\n\n🏢 Введите название компании-дистрибьютора:',
      { parse_mode: 'HTML' },
    );
    return true;
  }

  if (data === 'dist_reg:existing') {
    await ctx.answerCbQuery();
    const distributors = db
      .prepare('SELECT id, name FROM distributors WHERE is_active = 1 ORDER BY name')
      .all() as { id: number; name: string }[];
    if (distributors.length === 0) {
      await ctx.reply(
        '⚠️ Пока нет активных дистрибьюторов. Зарегистрируйте новую компанию.',
        {
          reply_markup: {
            inline_keyboard: [[{ text: '🆕 Зарегистрировать новую компанию', callback_data: 'dist_reg:new' }]],
          },
        }
      );
      return true;
    }
    distAppDrafts.set(tgId, { step: 'distributor', mode: 'existing' });
    await ctx.reply('🏢 Выберите дистрибьютора из списка:', {
      reply_markup: {
        inline_keyboard: distributors.map((d) => [
          { text: d.name, callback_data: `dist_app:dist:${d.id}` },
        ]),
      },
    });
    return true;
  }

  if (data.startsWith('dist_app:dist:')) {
    const distributorId = parseInt(data.slice('dist_app:dist:'.length), 10);
    const draft = distAppDrafts.get(tgId);
    if (!draft || draft.step !== 'distributor') {
      await ctx.answerCbQuery();
      return false;
    }
    const distributor = db
      .prepare('SELECT name FROM distributors WHERE id = ?')
      .get(distributorId) as { name: string } | undefined;
    if (!distributor) {
      await ctx.answerCbQuery('Дистрибьютор не найден.');
      return false;
    }
    await ctx.answerCbQuery();
    distAppDrafts.set(tgId, {
      ...draft,
      step: 'personal_name',
      distributor_id: distributorId,
      distributor_name: distributor.name,
    });
    await ctx.reply('👤 Введите ваше ФИО:');
    return true;
  }

  return false;
}

