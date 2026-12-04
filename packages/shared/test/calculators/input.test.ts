import { describe, expect, it } from 'vitest';
import { checkNumber, parseDecimal } from '../../src/calculators/input';

describe('parseDecimal', () => {
  it('reads plain and comma decimals, blank as null', () => {
    expect(parseDecimal('12')).toBe(12);
    expect(parseDecimal(' 12.5 ')).toBe(12.5);
    expect(parseDecimal('12,5')).toBe(12.5);
    expect(parseDecimal('.5')).toBe(0.5);
    expect(parseDecimal('12.')).toBe(12);
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('   ')).toBeNull();
  });
  it('anything else is NaN (no signs, exponents or letters)', () => {
    for (const t of ['-5', '1e3', 'abc', '12mm', '1.2.3', '+4']) expect(parseDecimal(t)).toBeNaN();
  });
});

describe('checkNumber', () => {
  const age = { what: 'Age', min: 18, max: 90, unit: 'years', whole: true };
  it('in range', () => expect(checkNumber('30', age)).toEqual({ ok: true, value: 30 }));
  it('required and blank', () => expect(checkNumber('', age)).toEqual({ ok: false, error: 'Enter age (18–90 years).' }));
  it('optional and blank', () => expect(checkNumber('', { ...age, required: false })).toEqual({ ok: true, value: null }));
  it('not a number', () => expect(checkNumber('abc', age)).toEqual({ ok: false, error: 'Age must be a number.' }));
  it('not whole', () => expect(checkNumber('30.5', age)).toEqual({ ok: false, error: 'Age must be a whole number.' }));
  it('edges are allowed, outside is not', () => {
    expect(checkNumber('18', age).ok).toBe(true);
    expect(checkNumber('90', age).ok).toBe(true);
    expect(checkNumber('17', age)).toEqual({ ok: false, error: 'Age must be 18–90 years.' });
    expect(checkNumber('91', age).ok).toBe(false);
  });
  it('no unit', () => expect(checkNumber('0', { what: 'Seconds', min: 0, max: 59 })).toEqual({ ok: true, value: 0 }));
});
