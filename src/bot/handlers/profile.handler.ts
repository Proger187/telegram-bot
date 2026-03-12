import { Context } from 'telegraf';
import Database from 'better-sqlite3';
import { UsersRepository } from '../../db/repositories/users.repository';
import {
  StoreProfilesRepository,
  StoreProfileEntity,
} from '../../db/repositories/store-profiles.repository';
import { StoreAddressesRepository } from '../../db/repositories/store-addresses.repository';
import { startRegistrationWithPrefill } from '../flows/registration.flow';

// ---------------------------------------------------------------------------
// Mini-FSM for "add address" — keyed by tg_id
// ---------------------------------------------------------------------------

type AddAddrStep = 'enter_address' | 'enter_comment';

type AddAddrDraft = {
  step: AddAddrStep;
  address?: string;
};

const addAddrDrafts = new Map<number, AddAddrDraft>();

export function isAddAddrActive(tgId: number): boolean {
  return addAddrDrafts.has(tgId);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeHtml(s: string | null | undefined): string {
  if (!s) return '—';
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const STORE_TYPE_LABELS: Record<string, string> = {
  grocery: 'Продуктовый',
  liquor: 'Спиртные напитки',
  mixed: 'Смешанный',
  supermarket: 'Супермаркет',
  horeca: 'Общепит / HoReCa',
  other: 'Другое',
};

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Наличные',
  bank_transfer: 'Безналичный',
  elsom: 'Элсом / Мбанк',
  any: 'Любой',
};

const DELIVERY_TIME_LABELS: Record<string, string> = {
  morning: 'Утро (8:00–12:00)',
  afternoon: 'День (12:00–17:00)',
  evening: 'Вечер (17:00–21:00)',
  anytime: 'Любое время',
};

function formatProfile(p: StoreProfileEntity): string {
  const lines = [
    '👤 <b>Мои данные</b>\n',
    `👤 Контактное лицо: <b>${escapeHtml(p.contact_full_name)}</b>`,
    `📞 Основной телефон: ${escapeHtml(p.phone_primary)}`,
    `📞 Доп. телефон: ${escapeHtml(p.phone_secondary)}`,
    `🏪 Название магазина: <b>${escapeHtml(p.store_name)}</b>`,
    `📄 Юр. название: ${escapeHtml(p.legal_name)}`,
    `🏬 Тип магазина: ${escapeHtml(p.store_type ? (STORE_TYPE_LABELS[p.store_type] ?? p.store_type) : null)}`,
    `🏙 Город: ${escapeHtml(p.city)}`,
    `💳 Оплата: ${escapeHtml(p.payment_type ? (PAYMENT_LABELS[p.payment_type] ?? p.payment_type) : null)}`,
    `⏰ Время доставки: ${escapeHtml(p.preferred_delivery_time ? (DELIVERY_TIME_LABELS[p.preferred_delivery_time] ?? p.preferred_delivery_time) : null)}`,
    `💬 Комм. к доставке: ${escapeHtml(p.delivery_comment)}`,
  ];
  return lines.join('\n');
}

const profileActionKeyboard = {
  inline_keyboard: [
    [
      { text: '✏️ Редактировать', callback_data: 'profile:edit' },
      { text: '📍 Адреса доставки', callback_data: 'profile:addresses' },
    ],
  ],
};

// ---------------------------------------------------------------------------
// Public handlers
// ---------------------------------------------------------------------------

export async function handleMyProfile(ctx: Context, db: Database.Database): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const user = new UsersRepository(db).findByTgId(tgId);
  if (!user) {
    await ctx.reply('❌ Профиль не найден. Нажмите /start для регистрации.');
    return;
  }

  const profile = new StoreProfilesRepository(db).findByUserId(user.id);
  if (!profile || !profile.registration_complete) {
    await ctx.reply('📝 Ваш профиль ещё не заполнен. Нажмите /start для регистрации.');
    return;
  }

  await ctx.reply(formatProfile(profile), {
    parse_mode: 'HTML',
    reply_markup: profileActionKeyboard,
  });
}

export async function handleProfileAddresses(ctx: Context, db: Database.Database): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const user = new UsersRepository(db).findByTgId(tgId);
  if (!user) return;

  const profile = new StoreProfilesRepository(db).findByUserId(user.id);
  if (!profile) return;

  const addresses = new StoreAddressesRepository(db).listByProfile(profile.id);

  if (addresses.length === 0) {
    await ctx.reply(
      '📍 <b>Адреса доставки</b>\n\nУ вас ещё нет сохранённых адресов.',
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '➕ Добавить адрес', callback_data: 'profile:add_addr' }],
          ],
        },
      },
    );
    return;
  }

  const rows = addresses.map((a) => {
    const label = a.is_default ? `✅ ${a.address}` : a.address;
    const btns: Array<{ text: string; callback_data: string }> = [];
    if (!a.is_default) {
      btns.push({ text: '✅ По умолчанию', callback_data: `profile:set_default:${a.id}` });
    }
    btns.push({ text: '🗑 Удалить', callback_data: `profile:del_addr:${a.id}` });
    return [{ text: label, callback_data: `noop` }, ...btns];
  });

  await ctx.reply(
    '📍 <b>Адреса доставки</b>',
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...rows,
          [{ text: '➕ Добавить адрес', callback_data: 'profile:add_addr' }],
          [{ text: '◀ Назад', callback_data: 'profile:back' }],
        ],
      },
    },
  );
}

// ---------------------------------------------------------------------------
// Callback router — profile:*
// ---------------------------------------------------------------------------

export function isProfileCallback(data: string): boolean {
  return data.startsWith('profile:');
}

export async function handleProfileCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  await ctx.answerCbQuery().catch(() => {/* ignore */});

  if (data === 'profile:edit') {
    await startRegistrationWithPrefill(ctx, db);
    return true;
  }

  if (data === 'profile:addresses') {
    await handleProfileAddresses(ctx, db);
    return true;
  }

  if (data === 'profile:add_addr') {
    addAddrDrafts.set(tgId, { step: 'enter_address' });
    await ctx.reply('📍 Введите новый <b>адрес доставки</b> (улица, дом, ориентир):', {
      parse_mode: 'HTML',
    });
    return true;
  }

  if (data === 'profile:back') {
    await handleMyProfile(ctx, db);
    return true;
  }

  if (data.startsWith('profile:del_addr:')) {
    const addrId = parseInt(data.split(':')[2], 10);
    if (!Number.isFinite(addrId)) return false;

    const user = new UsersRepository(db).findByTgId(tgId);
    if (!user) return false;
    const profile = new StoreProfilesRepository(db).findByUserId(user.id);
    if (!profile) return false;

    // Only delete addresses belonging to this user's profile
    db.prepare(
      'DELETE FROM store_addresses WHERE id = ? AND store_profile_id = ?',
    ).run(addrId, profile.id);

    await handleProfileAddresses(ctx, db);
    return true;
  }

  if (data.startsWith('profile:set_default:')) {
    const addrId = parseInt(data.split(':')[2], 10);
    if (!Number.isFinite(addrId)) return false;

    const user = new UsersRepository(db).findByTgId(tgId);
    if (!user) return false;
    const profile = new StoreProfilesRepository(db).findByUserId(user.id);
    if (!profile) return false;

    new StoreAddressesRepository(db).setDefault(addrId, profile.id);
    await handleProfileAddresses(ctx, db);
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Text handler — add-address mini-FSM
// ---------------------------------------------------------------------------

/**
 * Returns true if the text was consumed by the add-address mini-FSM.
 */
export async function handleProfileText(
  ctx: Context,
  tgId: number,
  text: string,
  db: Database.Database,
): Promise<boolean> {
  const draft = addAddrDrafts.get(tgId);
  if (!draft) return false;

  const val = text.trim();

  if (draft.step === 'enter_address') {
    if (!val) {
      await ctx.reply('⚠️ Адрес не может быть пустым. Введите адрес:');
      return true;
    }
    draft.address = val;
    draft.step = 'enter_comment';
    addAddrDrafts.set(tgId, draft);
    await ctx.reply('💬 Добавьте комментарий (ориентир, этаж, домофон) или отправьте <b>-</b> чтобы пропустить:', {
      parse_mode: 'HTML',
    });
    return true;
  }

  if (draft.step === 'enter_comment') {
    const comment = val === '-' ? null : val || null;

    addAddrDrafts.delete(tgId);

    const user = new UsersRepository(db).findByTgId(tgId);
    if (!user) return true;
    const profile = new StoreProfilesRepository(db).findByUserId(user.id);
    if (!profile) return true;

    new StoreAddressesRepository(db).addAddress(profile.id, draft.address!, comment, false);

    await ctx.reply('✅ Адрес добавлен.');
    await handleProfileAddresses(ctx, db);
    return true;
  }

  return false;
}
