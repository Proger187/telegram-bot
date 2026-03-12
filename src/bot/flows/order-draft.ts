// ---------------------------------------------------------------------------
// OrderDraft FSM  Task 3.3 (multi-level catalog navigation)
// ---------------------------------------------------------------------------

export type OrderDraftStep =
  | 'select_distributor'
  | 'select_category'
  | 'select_subcategory'
  | 'select_brand'
  | 'select_product'
  | 'view_product'
  | 'enter_qty'
  | 'added_to_cart';

export type OrderDraft = {
  step: OrderDraftStep;
  distributorId?: number;
  distributorName?: string;
  categoryId?: number;
  categoryName?: string;
  subcategoryId?: number;
  subcategoryName?: string;
  brandId?: number | null;
  brandName?: string | null;
  productId?: number;
  productName?: string;
  productMinQty?: number;
  productImageUrl?: string | null;
};

// ---------------------------------------------------------------------------
// In-memory store keyed by Telegram user id
// ---------------------------------------------------------------------------
const drafts = new Map<number, OrderDraft>();

export function getDraft(tgId: number): OrderDraft | undefined {
  return drafts.get(tgId);
}

export function setDraft(tgId: number, draft: OrderDraft): void {
  drafts.set(tgId, draft);
}

export function clearDraft(tgId: number): void {
  drafts.delete(tgId);
}
