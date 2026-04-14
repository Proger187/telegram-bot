import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { appendOrderToExcel, OrderExcelRow, EXCEL_PATH } from '../src/services/orders-excel-sync.service';
import fs from 'node:fs/promises';
import ExcelJS from 'exceljs';

const sampleRow: OrderExcelRow = {
  orderNumber: 'ORD-TEST-0001',
  createdAt: '2026-03-18 10:00',
  storeName: 'Test Shop',
  contactName: 'Ivan',
  phone: '+996700000001',
  address: 'ул. Ленина 1',
  products: 'Cola ×2',
  distributor: 'Dist A',
  deliveryTime: 'Утро',
  total: 1000,
  commission: 50,
  status: 'В обработке',
};

describe('appendOrderToExcel', () => {
  beforeEach(async () => {
    await fs.unlink(EXCEL_PATH).catch(() => {});
  });

  afterEach(async () => {
    await fs.unlink(EXCEL_PATH).catch(() => {});
  });

  it('creates the file and appends a row', async () => {
    await appendOrderToExcel(sampleRow);
    const stat = await fs.stat(EXCEL_PATH);
    expect(stat.size).toBeGreaterThan(0);
  });

  it('appends a second row without losing the first', async () => {
    const row2: OrderExcelRow = { ...sampleRow, orderNumber: 'ORD-TEST-0002', total: 2000, commission: 100 };

    await appendOrderToExcel(sampleRow);
    await appendOrderToExcel(row2);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(EXCEL_PATH);
    const sheet = wb.getWorksheet('Заказы');

    // Find the two data rows by scanning (use column index 1 = orderNumber)
    const dataRows: string[] = [];
    sheet?.eachRow((row) => {
      const v = row.getCell(1).value as string | null;
      if (v && v.startsWith('ORD-TEST-')) dataRows.push(v);
    });

    expect(dataRows).toHaveLength(2);
    expect(dataRows[0]).toBe('ORD-TEST-0001');
    expect(dataRows[1]).toBe('ORD-TEST-0002');
  });
});
