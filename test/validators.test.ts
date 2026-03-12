import { describe, it, expect } from 'vitest';
import { validatePhone, validateAddress, ADDRESS_MIN_LEN } from '../src/utils/validators';

// ---------------------------------------------------------------------------
// validatePhone
// ---------------------------------------------------------------------------

describe('validatePhone', () => {
  // --- valid inputs ---

  it('accepts +996 number with spaces and returns normalised form', () => {
    const result = validatePhone('+996 555 12 34 56');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.normalized).toBe('+996555123456');
  });

  it('accepts +996 without spaces', () => {
    const result = validatePhone('+996555001122');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.normalized).toBe('+996555001122');
  });

  it('accepts digits-only (no leading +)', () => {
    const result = validatePhone('0555123456');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.normalized).toBe('0555123456');
  });

  it('strips dashes and parentheses', () => {
    const result = validatePhone('+7 (999) 123-45-67');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.normalized).toBe('+79991234567');
  });

  it('strips dots', () => {
    const result = validatePhone('996.555.001.122');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.normalized).toBe('996555001122');
  });

  it('preserves leading + when present', () => {
    const result = validatePhone('+1234567');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.normalized).toMatch(/^\+/);
  });

  it('does NOT add + when number starts with digits only', () => {
    const result = validatePhone('1234567');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.normalized).not.toMatch(/^\+/);
  });

  // --- minimum length ---

  it('accepts 7-digit number (minimum)', () => {
    const result = validatePhone('1234567');
    expect(result.ok).toBe(true);
  });

  it('accepts 15-digit number (maximum)', () => {
    const result = validatePhone('123456789012345');
    expect(result.ok).toBe(true);
  });

  // --- invalid inputs ---

  it('rejects number with fewer than 7 digits', () => {
    const result = validatePhone('12345');
    expect(result.ok).toBe(false);
  });

  it('rejects number with more than 15 digits', () => {
    const result = validatePhone('1234567890123456');
    expect(result.ok).toBe(false);
  });

  it('rejects empty string', () => {
    const result = validatePhone('');
    expect(result.ok).toBe(false);
  });

  it('rejects whitespace-only input', () => {
    const result = validatePhone('   ');
    expect(result.ok).toBe(false);
  });

  it('rejects letters', () => {
    const result = validatePhone('abc+defgh');
    expect(result.ok).toBe(false);
  });

  it('returns an error string on failure', () => {
    const result = validatePhone('123');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(typeof result.error).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// validateAddress
// ---------------------------------------------------------------------------

describe('validateAddress', () => {
  it(`accepts address with exactly ${ADDRESS_MIN_LEN} characters`, () => {
    const result = validateAddress('A'.repeat(ADDRESS_MIN_LEN));
    expect(result.ok).toBe(true);
  });

  it('accepts a normal address', () => {
    const result = validateAddress('ул. Ленина 1, кв. 5');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe('ул. Ленина 1, кв. 5');
  });

  it('trims surrounding whitespace before validation', () => {
    const result = validateAddress('  ул. Ленина 1  ');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe('ул. Ленина 1');
  });

  it(`rejects address shorter than ${ADDRESS_MIN_LEN} chars`, () => {
    const result = validateAddress('short');
    expect(result.ok).toBe(false);
  });

  it('rejects empty string', () => {
    const result = validateAddress('');
    expect(result.ok).toBe(false);
  });

  it('rejects whitespace-only input', () => {
    const result = validateAddress('         ');
    expect(result.ok).toBe(false);
  });

  it('returns an error string on failure', () => {
    const result = validateAddress('нет');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(typeof result.error).toBe('string');
  });
});
