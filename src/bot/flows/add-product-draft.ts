// ---------------------------------------------------------------------------
// Add-product FSM — draft types and in-memory store
// ---------------------------------------------------------------------------

export type AddProductStep =
  | 'ap_name'
  | 'ap_description'
  | 'ap_price'
  | 'ap_min_qty'
  | 'ap_new_cat'      // inline category creation when none exist
  | 'ap_new_sub'      // inline subcategory creation after new category
  | 'ap_category'
  | 'ap_subcategory'
  | 'ap_photos'
  | 'ap_done';

export type AddProductDraft = {
  step: AddProductStep;
  name?: string;
  description?: string;
  price?: number;
  min_qty?: number;
  category_id?: number;
  subcategory_id?: number;
  photo_file_ids?: string[]; // up to 3
  distributor_id?: number;
};

export const addProductDrafts = new Map<number, AddProductDraft>();
