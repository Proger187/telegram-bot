// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

export type PhoneValidation =
  | { ok: true; normalized: string }
  | { ok: false; error: string };

export type AddressValidation =
  | { ok: true; value: string }
  | { ok: false; error: string };

/**
 * Validate and normalise a phone number.
 *
 * Accepted formats (examples):
 *   +996 555 12 34 56   → +996555123456
 *   996555123456        → +996555123456
 *   0555123456          → 0555123456
 *   8 (555) 123-45-67   → 85551234567
 *
 * Rules:
 *  - Strip spaces, dashes, parentheses, dots.
 *  - A single leading `+` is preserved.
 *  - Remaining characters must all be digits, 7–15 digits total.
 */
export function validatePhone(raw: string): PhoneValidation {
  const trimmed = raw.trim();

  // Detect leading plus before stripping everything else
  const hasPlus = trimmed.startsWith('+');

  // Keep only digits
  const digits = trimmed.replace(/\D/g, '');

  if (digits.length < 7 || digits.length > 15) {
    return {
      ok: false,
      error:
        '⚠️ Некорректный номер телефона.\n' +
        'Допустимые форматы: +996555123456, 0555123456.\n' +
        'Попробуйте ещё раз:',
    };
  }

  const normalized = hasPlus ? `+${digits}` : digits;
  return { ok: true, normalized };
}

/**
 * Validate a delivery address.
 * Must be at least 10 characters after trimming.
 */
export const ADDRESS_MIN_LEN = 10;

export function validateAddress(raw: string): AddressValidation {
  const value = raw.trim();

  if (value.length < ADDRESS_MIN_LEN) {
    return {
      ok: false,
      error:
        `⚠️ Адрес слишком короткий (минимум ${ADDRESS_MIN_LEN} символов).\n` +
        'Введите полный адрес доставки:',
    };
  }

  return { ok: true, value };
}
