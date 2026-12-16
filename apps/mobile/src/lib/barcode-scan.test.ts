import { describe, expect, it, vi } from 'vitest';
import { BARCODE_TYPES, cleanBarcode, resolveScan } from './barcode-scan';

describe('cleanBarcode', () => {
  it('accepts 8 to 14 digits', () => {
    expect(cleanBarcode('12345678')).toBe('12345678');
    expect(cleanBarcode(' 5449000000996 ')).toBe('5449000000996');
    expect(cleanBarcode('12345678901234')).toBe('12345678901234');
  });
  it('refuses anything else', () => {
    for (const bad of ['1234567', '123456789012345', 'abc12345678', '1234 5678', 'https://x.test/1', '', null, undefined, 42]) {
      expect(cleanBarcode(bad)).toBeNull();
    }
  });
  it('scans product barcodes only', () => {
    expect([...BARCODE_TYPES]).toEqual(['ean13', 'ean8', 'upc_a', 'upc_e']);
  });
});

describe('resolveScan', () => {
  it('returns the found food', async () => {
    const lookup = vi.fn().mockResolvedValue({ name: 'Bar' });
    expect(await resolveScan('5449000000996', lookup)).toEqual({ kind: 'found', food: { name: 'Bar' } });
    expect(lookup).toHaveBeenCalledWith('5449000000996');
  });
  it('keeps the digits when not found', async () => {
    expect(await resolveScan('5449000000996', () => Promise.resolve(null))).toEqual({ kind: 'not_found', code: '5449000000996' });
  });
  it('never looks up invalid digits', async () => {
    const lookup = vi.fn();
    expect(await resolveScan('12ab', lookup)).toEqual({ kind: 'invalid' });
    expect(lookup).not.toHaveBeenCalled();
  });
  it('passes lookup failures on', async () => {
    await expect(resolveScan('5449000000996', () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
  });
});
