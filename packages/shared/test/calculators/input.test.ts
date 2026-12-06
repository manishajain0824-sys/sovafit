import { describe, expect, it } from 'vitest';
import { checkNumber, lbRange, parseDecimal, typedNumberText, weightInKg } from '../../src/calculators/input';
import { KG_PER_LB } from '../../src/units/units';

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
    for (const t of ['-5', '1e3', 'abc', '12mm', '1.2.3', '+4', '.', '..5', '1..', '12.5.']) expect(parseDecimal(t)).toBeNaN();
  });
  it('accepts the same strings as before the ReDoS fix: digits, with an optional point and decimals, or .digits', () => {
    const accepted = ['0', '7', '12', '12.5', '0.25', '.5', '12.', '007', '1.'];
    const refused = ['.', '1.2.3', '1..2', 'a1', '1a', '5.5.', '..5'];
    for (const t of accepted) expect(parseDecimal(t)).toBe(Number(t));
    for (const t of refused) expect(parseDecimal(t)).toBeNaN();
  });
  it('a long run of digits with a bad tail is answered at once (no catastrophic backtracking)', () => {
    const start = performance.now();
    expect(parseDecimal(`${'1'.repeat(50_000)}x`)).toBeNaN();
    expect(performance.now() - start).toBeLessThan(200);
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

describe('lbRange and weightInKg (unit switch at the edges)', () => {
  it('widens the pound range so a converted edge stays valid', () => {
    expect(lbRange({ min: 30, max: 250 })).toEqual({ min: 66.1, max: 551.2 });
    expect(lbRange({ min: 20, max: 400 })).toEqual({ min: 44.0, max: 881.9 });
  });
  it('every kg edge, converted to 1-decimal lb, passes the lb check', () => {
    for (const kg of [{ min: 30, max: 250 }, { min: 20, max: 400 }]) {
      const lb = lbRange(kg);
      for (const edge of [kg.min, kg.max]) {
        const shown = Math.round((edge / KG_PER_LB) * 10) / 10;
        expect(checkNumber(String(shown), { what: 'Weight', ...lb }).ok).toBe(true);
      }
    }
  });
  it('keeps the kilograms inside the range', () => {
    expect(weightInKg(66.1, 'lb', { min: 30, max: 250 })).toBe(30);
    expect(weightInKg(551.2, 'lb', { min: 30, max: 250 })).toBe(250);
    expect(weightInKg(172, 'lb', { min: 30, max: 250 })).toBeCloseTo(78.018, 3);
    expect(weightInKg(78, 'kg', { min: 30, max: 250 })).toBe(78);
  });
});

describe('typedNumberText (iPad numbers keyboard has a comma key, PR #211)', () => {
  it('drops thousands commas', () => {
    expect(typedNumberText('1,200')).toBe('1200');
    expect(typedNumberText(' 12,345,678 ')).toBe('12345678');
    expect(typedNumberText('-1,500.5')).toBe('-1500.5');
  });
  it('reads one decimal comma', () => {
    expect(typedNumberText('80,5')).toBe('80.5');
    expect(typedNumberText('0,250')).toBe('0.250');
    expect(typedNumberText(',5')).toBe('.5');
    expect(typedNumberText('12,')).toBe('12.');
  });
  it('leaves ambiguous text as it is (the caller rejects it)', () => {
    expect(typedNumberText('1,234,5')).toBe('1,234,5');
    expect(typedNumberText('1.200,5')).toBe('1.200,5');
    expect(typedNumberText('1,2,3')).toBe('1,2,3');
    expect(typedNumberText('12.5')).toBe('12.5');
    expect(typedNumberText('')).toBe('');
  });
  it('parseDecimal: thousands, decimal comma, ambiguous is NaN', () => {
    expect(parseDecimal('1,200')).toBe(1200);
    expect(parseDecimal('80,5')).toBe(80.5);
    expect(parseDecimal('1,234,5')).toBeNaN();
    expect(parseDecimal('1e3')).toBeNaN();
  });
});
