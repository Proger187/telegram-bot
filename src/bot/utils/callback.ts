/**
 * Compact callback_data encoding for Telegram inline keyboards.
 *
 * Telegram hard limit: 64 bytes per callback_data string.
 *
 * V1 legacy format (old flow):  "o:<orderId>:<code>"
 *   code: a=accept  c=cancel  d=delivery  x=done
 *
 * V2 order-action format:  "oa:<orderId>:<action>"
 *   action: accept | reject
 *   Example: "oa:42:accept" = 12 bytes  well within 64.
 */

// ---------------------------------------------------------------------------
// V1 (legacy)  kept so old encoded messages still decode during transition
// ---------------------------------------------------------------------------

const CB_TYPE_ORDER = 'o';

const ACTION_CODES_V1 = {
  accept: 'a',
  cancel: 'c',
  delivery: 'd',
  done: 'x',
} as const;

const CODE_TO_ACTION_V1 = Object.fromEntries(
  Object.entries(ACTION_CODES_V1).map(([action, code]) => [code, action]),
) as Record<string, string>;

/** @deprecated Use encodeOrderActionV2 for new orders. */
export type OrderAction = keyof typeof ACTION_CODES_V1;

/** @deprecated */
export function encodeOrderAction(orderId: number, action: OrderAction): string {
  const code = ACTION_CODES_V1[action];
  return `${CB_TYPE_ORDER}:${orderId}:${code}`;
}

export type DecodedOrderAction = {
  type: 'order_action';
  orderId: number;
  action: OrderAction;
};

/** @deprecated Use decodeOrderActionV2. */
export function decodeOrderAction(data: string): DecodedOrderAction | null {
  const parts = data.split(':');
  if (parts.length !== 3 || parts[0] !== CB_TYPE_ORDER) return null;
  const orderId = Number(parts[1]);
  if (!Number.isInteger(orderId) || orderId <= 0) return null;
  const action = CODE_TO_ACTION_V1[parts[2]] as OrderAction | undefined;
  if (!action) return null;
  return { type: 'order_action', orderId, action };
}

// ---------------------------------------------------------------------------
// V2  "oa:<orderId>:<action>"  (accept | reject)
// ---------------------------------------------------------------------------

export type OrderActionV2 = 'accept' | 'reject';

export function encodeOrderActionV2(orderId: number, action: OrderActionV2): string {
  return `oa:${orderId}:${action}`;
}

export type DecodedOrderActionV2 = {
  type: 'order_action_v2';
  orderId: number;
  action: OrderActionV2;
};

export function decodeOrderActionV2(data: string): DecodedOrderActionV2 | null {
  if (!data.startsWith('oa:')) return null;
  const parts = data.split(':');
  if (parts.length !== 3) return null;
  const orderId = Number(parts[1]);
  if (!Number.isInteger(orderId) || orderId <= 0) return null;
  if (parts[2] !== 'accept' && parts[2] !== 'reject') return null;
  return { type: 'order_action_v2', orderId, action: parts[2] as OrderActionV2 };
}

export type DecodedCallback = DecodedOrderAction | DecodedOrderActionV2;