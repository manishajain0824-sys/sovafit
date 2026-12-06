import { describe, expect, it } from 'vitest';
import { calculate } from './pricing-calculator';

describe('calculate', () => {
  it('says "incl. GST" only once Sovafit is GST-registered', () => {
    expect(calculate(20, false, 'inr').per).toBe('a month');
    expect(calculate(20, false, 'inr', true).per).toBe('a month, incl. GST');
    expect(calculate(20, true, 'usd', true).per).toBe('a year');
  });
});
