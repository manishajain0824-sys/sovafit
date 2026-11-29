import { describe, expect, it } from 'vitest';
import { amrOf, freshCode, normaliseCode } from './fresh';

const NOW = 1_800_000_000;

describe('freshCode', () => {
  it('counts an authenticator code from the last 10 minutes', () => {
    expect(freshCode([{ method: 'totp', timestamp: NOW - 599 }], NOW)).toBe(true);
  });
  it('not an older one, a password, or one from the future', () => {
    expect(freshCode([{ method: 'totp', timestamp: NOW - 601 }], NOW)).toBe(false);
    expect(freshCode([{ method: 'password', timestamp: NOW }], NOW)).toBe(false);
    expect(freshCode([{ method: 'totp', timestamp: NOW + 600 }], NOW)).toBe(false);
  });
});

describe('amrOf', () => {
  it('keeps only well-formed entries', () => {
    expect(amrOf({ amr: [{ method: 'totp', timestamp: 5 }, 'password', { method: 1 }, null] })).toEqual([{ method: 'totp', timestamp: 5 }]);
    expect(amrOf({})).toEqual([]);
    expect(amrOf(null)).toEqual([]);
  });
});

describe('normaliseCode', () => {
  it('six digits only', () => {
    expect(normaliseCode(' 123 456 ')).toBe('123456');
    expect(normaliseCode('12345')).toBeNull();
    expect(normaliseCode('12345a')).toBeNull();
    expect(normaliseCode(123456)).toBeNull();
  });
});
