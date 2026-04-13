import { google } from 'googleapis';
import { config } from '../config/env.js';

function isConfigured(): boolean {
  return !!(
    config.GOOGLE_SHEETS_ID &&
    config.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
    config.GOOGLE_PRIVATE_KEY
  );
}

function getAuth() {
  return new google.auth.JWT({
    email: config.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: config.GOOGLE_PRIVATE_KEY,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

export interface SheetOrderRow {
  orderNumber: string;
  createdAt: string;    // 'YYYY-MM-DD HH:MM'
  storeName: string;
  contactName: string;
  phone: string;
  address: string;
  products: string;     // 'Product A ×2, Product B ×1'
  total: number;
  status: string;
}

/**
 * Appends one order row to the Google Sheet.
 * Sheet must have a tab named "Заказы" (if missing the first sheet is used).
 * Call with void — do NOT await in request-handling code.
 */
export async function appendOrderToSheet(row: SheetOrderRow): Promise<void> {
  if (!isConfigured()) return;

  try {
    const auth = getAuth();
    const sheets = google.sheets({ version: 'v4', auth });

    const values = [[
      row.orderNumber,
      row.createdAt,
      row.storeName,
      row.contactName,
      row.phone,
      row.address,
      row.products,
      row.total,
      row.status,
    ]];

    await sheets.spreadsheets.values.append({
      spreadsheetId: config.GOOGLE_SHEETS_ID!,
      range: 'Заказы!A:I',
      valueInputOption: 'USER_ENTERED',
      requestBody: { values },
    });
  } catch (err) {
    console.error('[GoogleSheets] Failed to append order row:', err);
  }
}

/**
 * Ensures the spreadsheet has a header row on the "Заказы" tab.
 * Call once at startup after the bot is launched.
 * Safe to call repeatedly — checks if row 1 is already populated.
 */
export async function ensureSheetHeaders(): Promise<void> {
  if (!isConfigured()) return;

  try {
    const auth = getAuth();
    const sheets = google.sheets({ version: 'v4', auth });

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: config.GOOGLE_SHEETS_ID!,
      range: 'Заказы!A1:I1',
    });

    if (res.data.values && res.data.values.length > 0) return; // headers exist

    await sheets.spreadsheets.values.update({
      spreadsheetId: config.GOOGLE_SHEETS_ID!,
      range: 'Заказы!A1:I1',
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [[
          '№ Заказа', 'Дата', 'Магазин', 'Контакт', 'Телефон',
          'Адрес', 'Товары', 'Сумма (сом)', 'Статус',
        ]],
      },
    });
  } catch (err) {
    console.error('[GoogleSheets] Failed to ensure headers:', err);
  }
}
