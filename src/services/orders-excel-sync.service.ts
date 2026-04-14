import path from 'node:path';
import ExcelJS from 'exceljs';

export const EXCEL_PATH = path.resolve(process.cwd(), 'data', 'orders.xlsx');

const HEADERS = [
  { header: '№ Заказа',        key: 'orderNumber',   width: 22 },
  { header: 'Дата',            key: 'createdAt',     width: 18 },
  { header: 'Магазин',         key: 'storeName',     width: 28 },
  { header: 'Контакт',         key: 'contactName',   width: 24 },
  { header: 'Телефон',         key: 'phone',         width: 18 },
  { header: 'Адрес',           key: 'address',       width: 36 },
  { header: 'Товары',          key: 'products',      width: 50 },
  { header: 'Дистрибьютор',    key: 'distributor',   width: 24 },
  { header: 'Время доставки',  key: 'deliveryTime',  width: 26 },
  { header: 'Сумма (сом)',      key: 'total',         width: 14 },
  { header: 'Комиссия 5%',     key: 'commission',    width: 16 },
  { header: 'Статус',          key: 'status',        width: 16 },
];

export interface OrderExcelRow {
  orderNumber: string;
  createdAt: string;
  storeName: string;
  contactName: string;
  phone: string;
  address: string;
  products: string;
  distributor: string;
  deliveryTime: string;
  total: number;
  commission: number;
  status: string;
}

export async function appendOrderToExcel(row: OrderExcelRow): Promise<void> {
  try {
    const workbook = new ExcelJS.Workbook();
    const fs = await import('node:fs/promises');

    // Ensure data/ directory exists
    await fs.mkdir(path.dirname(EXCEL_PATH), { recursive: true });

    // Load existing file or create new workbook (skip empty/corrupted files)
    const fileStats = await fs.stat(EXCEL_PATH).catch(() => null);
    if (fileStats !== null && fileStats.size > 0) {
      await workbook.xlsx.readFile(EXCEL_PATH);
    }

    let sheet = workbook.getWorksheet('Заказы');
    if (!sheet) {
      sheet = workbook.addWorksheet('Заказы');
      sheet.getRow(1).font = { bold: true };
    }
    // Always (re-)apply column definitions so key-based addRow works after readFile
    sheet.columns = HEADERS;

    sheet.addRow(row);
    await workbook.xlsx.writeFile(EXCEL_PATH);
  } catch (err) {
    console.error('[orders-excel-sync] Failed to append order to Excel:', err);
  }
}
