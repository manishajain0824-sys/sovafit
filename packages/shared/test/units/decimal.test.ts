import { describe, expect, it } from 'vitest';
import { parseDecimalText } from '../../src/units/decimal';

describe('parseDecimalText (B2)', () => {
  it('reads a dot or a comma as the decimal mark', () => {
    expect(parseDecimalText('62.5')).toBe(62.5);
    expect(parseDecimalText('62,5')).toBe(62.5);
    expect(parseDecimalText(' 80,5 ')).toBe(80.5);
    expect(parseDecimalText('8')).toBe(8);
    expect(parseDecimalText('.5')).toBe(0.5);
    expect(parseDecimalText('62.')).toBe(62);
  });

  it('blank is null', () => {
    expect(parseDecimalText('')).toBeNull();
    expect(parseDecimalText('   ')).toBeNull();
  });

  it('refuses anything else, and a comma before exactly three digits (1,250 could be 1.25 or 1250)', () => {
    for (const bad of ['1,250', '1,200.5', '1.200,5', '-5', '5e3', 'abc', '6 2', '1.2.3', '.', ',', '62,5kg']) {
      expect(parseDecimalText(bad)).toBeUndefined();
    }
  });
});
