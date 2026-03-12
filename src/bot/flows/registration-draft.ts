// ---------------------------------------------------------------------------
// Registration FSM — draft types and in-memory store
// ---------------------------------------------------------------------------

export type RegistrationStep =
  | 'reg_full_name'
  | 'reg_phone_primary'
  | 'reg_phone_secondary'
  | 'reg_store_name'
  | 'reg_legal_name'
  | 'reg_store_type'
  | 'reg_city'
  | 'reg_address_1'
  | 'reg_payment_type'
  | 'reg_delivery_time'
  | 'reg_delivery_comment'
  | 'reg_done';

export type RegistrationDraft = {
  step: RegistrationStep;
  full_name?: string;
  phone_primary?: string;
  phone_secondary?: string;
  store_name?: string;
  legal_name?: string;
  store_type?: string;
  city?: string;
  address_1?: string;
  payment_type?: string;
  delivery_time?: string;
  delivery_comment?: string;
};

const drafts = new Map<number, RegistrationDraft>();

export function getRegDraft(tgId: number): RegistrationDraft | undefined {
  return drafts.get(tgId);
}

export function setRegDraft(tgId: number, draft: RegistrationDraft): void {
  drafts.set(tgId, draft);
}

export function clearRegDraft(tgId: number): void {
  drafts.delete(tgId);
}
