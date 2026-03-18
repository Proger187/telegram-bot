import ExcelJS from 'exceljs';
import Database from 'better-sqlite3';

export interface ExportRow {
  storeName: string;
  contactName: string;
  phone: string;
  address: string;
  products: string;       // comma-joined list "Product A ×2, Product B ×1"
  deliveryTime: string;
  orderTotal: number;
  commission: number;     // orderTotal × 0.05
  orderNumber: string;
  createdAt: string;
}

export async function buildDistributorExcel(
  db: Database.Database,
  distributorId: number,
  billingMonth: string, // format: 'YYYY-MM'
): Promise<Buffer> {
  // Query orders for this distributor in the given month
  const rows = db.prepare(`
    SELECT
      o.order_number,
      o.total_amount,
      o.created_at,
      sp.store_name,
      sp.contact_full_name,
      sp.phone_primary,
      sp.preferred_delivery_time,
      COALESCE(sa.address, '') AS delivery_address,
      GROUP_CONCAT(p.name || ' ×' || oi.qty, ', ') AS products
    FROM orders o
    JOIN store_profiles sp ON sp.id = o.store_profile_id
    LEFT JOIN store_addresses sa ON sa.id = o.delivery_address_id
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p ON p.id = oi.product_id
    WHERE o.distributor_id = ?
      AND strftime('%Y-%m', o.created_at) = ?
      AND o.status NOT IN ('cancelled')
    GROUP BY o.id
    ORDER BY o.created_at
  `).all(distributorId, billingMonth) as any[];

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Заказы');

  // Header row
  sheet.columns = [
    { header: '№ Заказа',          key: 'orderNumber',   width: 22 },
    { header: 'Магазин',           key: 'storeName',     width: 28 },
    { header: 'Контакт',           key: 'contactName',   width: 24 },
    { header: 'Телефон',           key: 'phone',         width: 18 },
    { header: 'Адрес доставки',    key: 'address',       width: 36 },
    { header: 'Товары',            key: 'products',      width: 50 },
    { header: 'Время доставки',    key: 'deliveryTime',  width: 26 },
    { header: 'Дата заказа',       key: 'createdAt',     width: 18 },
    { header: 'Сумма (сом)',        key: 'orderTotal',    width: 14 },
    { header: 'Комиссия 5% (сом)', key: 'commission',    width: 18 },
  ];

  // Style header
  sheet.getRow(1).font = { bold: true };

  let totalAmount = 0;
  let totalCommission = 0;

  for (const row of rows) {
    const commission = row.total_amount * 0.05;
    totalAmount += row.total_amount;
    totalCommission += commission;
    sheet.addRow({
      orderNumber:  row.order_number,
      storeName:    row.store_name,
      contactName:  row.contact_full_name,
      phone:        row.phone_primary,
      address:      row.delivery_address,
      products:     row.products,
      deliveryTime: row.preferred_delivery_time ?? '—',
      createdAt:    row.created_at.slice(0, 10),
      orderTotal:   row.total_amount,
      commission:   Math.round(commission * 100) / 100,
    });
  }

  // Totals row
  const totalsRow = sheet.addRow({
    orderNumber: 'ИТОГО',
    storeName:   '',
    contactName: '',
    phone:       '',
    address:     '',
    products:    '',
    deliveryTime:'',
    createdAt:   '',
    orderTotal:  Math.round(totalAmount * 100) / 100,
    commission:  Math.round(totalCommission * 100) / 100,
  });
  totalsRow.font = { bold: true };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
