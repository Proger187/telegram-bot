import { ReplyKeyboardMarkup } from 'telegraf/types';

export const shopMainKeyboard: ReplyKeyboardMarkup = {
  keyboard: [
    [{ text: '📦 Заказать' }, { text: '📋 Мои заказы' }],
    [{ text: '👤 Мои данные' }, { text: '❓ Поддержка' }],
  ],
  resize_keyboard: true,
};

export function getShopMainKeyboard(hasFavorites: boolean, hasOrders: boolean = false): ReplyKeyboardMarkup {
  const rows: { text: string }[][] = [
    [{ text: '📦 Заказать' }, { text: '📋 Мои заказы' }],
  ];
  if (hasOrders) rows.push([{ text: '🔁 Повторить последний заказ' }]);
  rows.push([{ text: '👤 Мои данные' }, { text: '❓ Поддержка' }]);
  if (hasFavorites) rows.push([{ text: '⭐ Избранное' }]);
  return { keyboard: rows, resize_keyboard: true };
}

export const SHOP_MAIN_TEXTS = [
  '📦 Заказать',
  '📋 Мои заказы',
  '👤 Мои данные',
  '❓ Поддержка',
  '⭐ Избранное',
  '🔁 Повторить последний заказ',
] as const;
