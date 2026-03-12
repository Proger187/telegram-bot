/** Fallback inline menu (shown to users without a recognized role) */
export const mainMenuKeyboard = {
  inline_keyboard: [
    [{ text: '🛍 Каталог', callback_data: 'menu:catalog' }],
    [{ text: '📋 Мои заказы', callback_data: 'menu:myorders' }],
    [{ text: '❓ Помощь', callback_data: 'menu:help' }],
  ],
};


export const CB_MENU = 'menu';

export type MenuAction = 'catalog' | 'myorders' | 'help';

export function isMenuCallback(data: string): boolean {
  return data.startsWith(`${CB_MENU}:`);
}

export function parseMenuCallback(data: string): MenuAction | null {
  const action = data.slice(CB_MENU.length + 1) as MenuAction;
  return ['catalog', 'myorders', 'help'].includes(action) ? action : null;
}
