import { describe, expect, it } from 'vitest';
import { readSeller, sellerComplete } from './seller';

const FULL = {
  NEXT_PUBLIC_SELLER_LEGAL_NAME: 'Test Person',
  NEXT_PUBLIC_SELLER_ADDRESS: '1 Test Road, Test City 110001, India',
  NEXT_PUBLIC_SELLER_PHONE: '+91 00000 00000',
  NEXT_PUBLIC_SELLER_GSTIN: '00TESTX0000X0Z0',
};

describe('seller details from the environment (never committed: the repo is public)', () => {
  it('reads and trims the four values', () => {
    expect(readSeller({ ...FULL, NEXT_PUBLIC_SELLER_LEGAL_NAME: '  Test Person ' }).legalName).toBe('Test Person');
    expect(readSeller(FULL).gstin).toBe('00TESTX0000X0Z0');
  });
  it('is complete only when all four are set', () => {
    expect(sellerComplete(FULL)).toBe(true);
    for (const key of Object.keys(FULL)) {
      expect(sellerComplete({ ...FULL, [key]: '' })).toBe(false);
      expect(sellerComplete({ ...FULL, [key]: '   ' })).toBe(false);
    }
    expect(sellerComplete({})).toBe(false);
  });
  it('gives null for a missing value', () => {
    expect(readSeller({}).address).toBeNull();
  });
});
