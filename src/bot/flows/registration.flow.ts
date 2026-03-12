import { Context } from 'telegraf';
import Database from 'better-sqlite3';
import {
  RegistrationDraft,
  RegistrationStep,
  getRegDraft,
  setRegDraft,
  clearRegDraft,
} from './registration-draft';
import { UsersRepository } from '../../db/repositories/users.repository';
import { StoreProfilesRepository } from '../../db/repositories/store-profiles.repository';
import { StoreAddressesRepository } from '../../db/repositories/store-addresses.repository';
import { shopMainKeyboard } from '../keyboards/shop-main';

// ---------------------------------------------------------------------------
// Inline keyboards for enumerated fields
// ---------------------------------------------------------------------------

const SKIP_BTN = [{ text: '⏭ Пропустить', callback_data: 'reg:skip' }];

const storeTypeKeyboard = {
  inline_keyboard: [
    [{ text: '🛒 Продуктовый', callback_data: 'reg:store_type:grocery' }],
    [{ text: '🍷 Спиртные напитки', callback_data: 'reg:store_type:liquor' }],
    [{ text: '🏪 Смешанный', callback_data: 'reg:store_type:mixed' }],
    [{ text: '🏬 Супермаркет', callback_data: 'reg:store_type:supermarket' }],
    [{ text: '🍽 Общепит / HoReCa', callback_data: 'reg:store_type:horeca' }],
    [{ text: '📦 Другое', callback_data: 'reg:store_type:other' }],
  ],
};

const paymentTypeKeyboard = {
  inline_keyboard: [
    [{ text: '💵 Наличные', callback_data: 'reg:payment_type:cash' }],
    [{ text: '💳 Безналичный', callback_data: 'reg:payment_type:bank_transfer' }],
    [{ text: '📲 Элсом / Мбанк', callback_data: 'reg:payment_type:elsom' }],
    [{ text: '🔀 Любой', callback_data: 'reg:payment_type:any' }],
  ],
};

const deliveryTimeKeyboard = {
  inline_keyboard: [
    [{ text: '🌅 Утро (8:00–12:00)', callback_data: 'reg:delivery_time:morning' }],
    [{ text: '☀️ День (12:00–17:00)', callback_data: 'reg:delivery_time:afternoon' }],
    [{ text: '🌇 Вечер (17:00–21:00)', callback_data: 'reg:delivery_time:evening' }],
    [{ text: '🕐 Любое время', callback_data: 'reg:delivery_time:anytime' }],
  ],
};

// ---------------------------------------------------------------------------
// Step prompts
// ---------------------------------------------------------------------------

async function askStep(ctx: Context, step: RegistrationStep): Promise<void> {
  switch (step) {
    case 'reg_full_name':
      await ctx.reply('📝 <b>Анкета магазина</b>\n\nШаг 1 из 11\n\n👤 Введите ваше <b>ФИО</b> (контактное лицо):', { parse_mode: 'HTML' });
      break;
    case 'reg_phone_primary':
      await ctx.reply('📞 Шаг 2 из 11\n\nВведите <b>основной номер телефона</b> (формат: +996XXXXXXXXX):', { parse_mode: 'HTML' });
      break;
    case 'reg_phone_secondary':
      await ctx.reply('📞 Шаг 3 из 11\n\nВведите <b>дополнительный номер телефона</b> (необязательно):', {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [SKIP_BTN] },
      });
      break;
    case 'reg_store_name':
      await ctx.reply('🏪 Шаг 4 из 11\n\nВведите <b>название магазина</b> (как оно известно покупателям):', { parse_mode: 'HTML' });
      break;
    case 'reg_legal_name':
      await ctx.reply('📄 Шаг 5 из 11\n\nВведите <b>юридическое название</b> организации (необязательно):', {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [SKIP_BTN] },
      });
      break;
    case 'reg_store_type':
      await ctx.reply('🏬 Шаг 6 из 11\n\nВыберите <b>тип торговой точки</b>:', {
        parse_mode: 'HTML',
        reply_markup: storeTypeKeyboard,
      });
      break;
    case 'reg_city':
      await ctx.reply('🏙 Шаг 7 из 11\n\nВведите <b>город или населённый пункт</b>:', { parse_mode: 'HTML' });
      break;
    case 'reg_address_1':
      await ctx.reply('📍 Шаг 8 из 11\n\nВведите <b>адрес доставки</b> (улица, дом, ориентир):', { parse_mode: 'HTML' });
      break;
    case 'reg_payment_type':
      await ctx.reply('💳 Шаг 9 из 11\n\nВыберите <b>удобный способ оплаты</b>:', {
        parse_mode: 'HTML',
        reply_markup: paymentTypeKeyboard,
      });
      break;
    case 'reg_delivery_time':
      await ctx.reply('⏰ Шаг 10 из 11\n\nВыберите <b>удобное время доставки</b>:', {
        parse_mode: 'HTML',
        reply_markup: deliveryTimeKeyboard,
      });
      break;
    case 'reg_delivery_comment':
      await ctx.reply('💬 Шаг 11 из 11\n\nДобавьте <b>комментарий к доставке</b> — например, код домофона, этаж, особые инструкции (необязательно):', {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [SKIP_BTN] },
      });
      break;
    case 'reg_done':
      break;
  }
}

// ---------------------------------------------------------------------------
// Step order
// ---------------------------------------------------------------------------

const STEP_ORDER: RegistrationStep[] = [
  'reg_full_name',
  'reg_phone_primary',
  'reg_phone_secondary',
  'reg_store_name',
  'reg_legal_name',
  'reg_store_type',
  'reg_city',
  'reg_address_1',
  'reg_payment_type',
  'reg_delivery_time',
  'reg_delivery_comment',
  'reg_done',
];

function nextStep(current: RegistrationStep): RegistrationStep {
  const idx = STEP_ORDER.indexOf(current);
  return STEP_ORDER[idx + 1] ?? 'reg_done';
}

// ---------------------------------------------------------------------------
// Finalize — persist to DB
// ---------------------------------------------------------------------------

async function finalizeRegistration(
  ctx: Context,
  tgId: number,
  draft: RegistrationDraft,
  db: Database.Database,
): Promise<void> {
  const usersRepo = new UsersRepository(db);
  const profilesRepo = new StoreProfilesRepository(db);
  const addressesRepo = new StoreAddressesRepository(db);

  const user = usersRepo.findByTgId(tgId);
  if (!user) return;

  // Persist full_name to users table
  if (draft.full_name) {
    usersRepo.setFullName(user.id, draft.full_name);
  }

  // Upsert store_profile
  const profile = profilesRepo.upsert({
    user_id: user.id,
    contact_full_name: draft.full_name ?? null,
    phone_primary: draft.phone_primary ?? null,
    phone_secondary: draft.phone_secondary ?? null,
    store_name: draft.store_name ?? null,
    legal_name: draft.legal_name ?? null,
    store_type: draft.store_type ?? null,
    city: draft.city ?? null,
    delivery_comment: draft.delivery_comment ?? null,
    preferred_delivery_time: draft.delivery_time ?? null,
    payment_type: draft.payment_type ?? null,
  });

  // Mark registration complete
  profilesRepo.setComplete(profile.id);

  // Add default delivery address
  if (draft.address_1) {
    addressesRepo.addAddress(profile.id, draft.address_1, null, true);
  }

  clearRegDraft(tgId);

  await ctx.reply(
    '✅ <b>Анкета заполнена!</b> Теперь вы можете оформить заказ.',
    {
      parse_mode: 'HTML',
      reply_markup: shopMainKeyboard,
    },
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Entry point — called when user selects role:shop_owner or /start with incomplete registration.
 */
export async function startRegistrationFlow(
  ctx: Context,
  db: Database.Database,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  // Check if there's an existing in-progress draft; if not, start from beginning
  const existing = getRegDraft(tgId);
  const step = existing?.step ?? 'reg_full_name';

  if (!existing) {
    setRegDraft(tgId, { step });
  }

  await askStep(ctx, step);
}

/**
 * Entry point for "✏️ Редактировать" — pre-fills draft from the existing store_profile
 * so the user can press through or override each step.
 */
export async function startRegistrationWithPrefill(
  ctx: Context,
  db: Database.Database,
): Promise<void> {
  const tgId = ctx.from?.id;
  if (!tgId) return;

  const usersRepo = new UsersRepository(db);
  const profilesRepo = new StoreProfilesRepository(db);

  const user = usersRepo.findByTgId(tgId);
  const profile = user ? profilesRepo.findByUserId(user.id) : null;

  const draft: RegistrationDraft = {
    step: 'reg_full_name',
    full_name: profile?.contact_full_name ?? undefined,
    phone_primary: profile?.phone_primary ?? undefined,
    phone_secondary: profile?.phone_secondary ?? undefined,
    store_name: profile?.store_name ?? undefined,
    legal_name: profile?.legal_name ?? undefined,
    store_type: profile?.store_type ?? undefined,
    city: profile?.city ?? undefined,
    // address_1 is not prefilled — addresses are managed separately
    payment_type: profile?.payment_type ?? undefined,
    delivery_time: profile?.preferred_delivery_time ?? undefined,
    delivery_comment: profile?.delivery_comment ?? undefined,
  };

  setRegDraft(tgId, draft);
  await askStep(ctx, 'reg_full_name');
}

export function isRegistrationCallback(data: string): boolean {
  return data.startsWith('reg:');
}

/**
 * Handles reg:skip and reg:<field>:<value> callbacks (enumerated fields).
 */
export async function handleRegistrationCallback(
  ctx: Context,
  data: string,
  db: Database.Database,
): Promise<boolean> {
  const tgId = ctx.from?.id;
  if (!tgId) return false;

  const draft = getRegDraft(tgId);
  if (!draft) return false;

  await ctx.answerCbQuery();

  // Skip button — advance without setting value
  if (data === 'reg:skip') {
    const next = nextStep(draft.step);
    if (next === 'reg_done') {
      await finalizeRegistration(ctx, tgId, draft, db);
      return true;
    }
    draft.step = next;
    setRegDraft(tgId, draft);
    await askStep(ctx, next);
    return true;
  }

  // Enumerated-field selection: reg:<field>:<value>
  const parts = data.split(':');
  if (parts.length !== 3 || parts[0] !== 'reg') return false;
  const [, field, value] = parts;

  switch (draft.step) {
    case 'reg_store_type':
      if (field !== 'store_type') return false;
      draft.store_type = value;
      break;
    case 'reg_payment_type':
      if (field !== 'payment_type') return false;
      draft.payment_type = value;
      break;
    case 'reg_delivery_time':
      if (field !== 'delivery_time') return false;
      draft.delivery_time = value;
      break;
    default:
      return false;
  }

  const next = nextStep(draft.step);
  if (next === 'reg_done') {
    await finalizeRegistration(ctx, tgId, draft, db);
    return true;
  }

  draft.step = next;
  setRegDraft(tgId, draft);
  await askStep(ctx, next);
  return true;
}

/**
 * Handles free-text inputs for the current registration step.
 * Returns true if the text was consumed by the registration FSM.
 */
export async function handleRegistrationText(
  ctx: Context,
  tgId: number,
  text: string,
  db: Database.Database,
): Promise<boolean> {
  const draft = getRegDraft(tgId);
  if (!draft) return false;

  const val = text.trim();

  switch (draft.step) {
    case 'reg_full_name':
      if (!val) { await askStep(ctx, draft.step); return true; }
      draft.full_name = val;
      break;
    case 'reg_phone_primary':
      if (!val) { await askStep(ctx, draft.step); return true; }
      draft.phone_primary = val;
      break;
    case 'reg_phone_secondary':
      draft.phone_secondary = val || undefined;
      break;
    case 'reg_store_name':
      if (!val) { await askStep(ctx, draft.step); return true; }
      draft.store_name = val;
      break;
    case 'reg_legal_name':
      draft.legal_name = val || undefined;
      break;
    case 'reg_store_type':
      // This step uses inline buttons; unexpected text — re-prompt
      await askStep(ctx, draft.step);
      return true;
    case 'reg_city':
      if (!val) { await askStep(ctx, draft.step); return true; }
      draft.city = val;
      break;
    case 'reg_address_1':
      if (!val) { await askStep(ctx, draft.step); return true; }
      draft.address_1 = val;
      break;
    case 'reg_payment_type':
      // This step uses inline buttons; unexpected text — re-prompt
      await askStep(ctx, draft.step);
      return true;
    case 'reg_delivery_time':
      // This step uses inline buttons; unexpected text — re-prompt
      await askStep(ctx, draft.step);
      return true;
    case 'reg_delivery_comment':
      draft.delivery_comment = val || undefined;
      break;
    default:
      return false;
  }

  const next = nextStep(draft.step);
  if (next === 'reg_done') {
    await finalizeRegistration(ctx, tgId, draft, db);
    return true;
  }

  draft.step = next;
  setRegDraft(tgId, draft);
  await askStep(ctx, next);
  return true;
}
