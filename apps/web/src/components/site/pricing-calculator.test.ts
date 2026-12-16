import { describe, expect, it } from 'vitest';
import { calculate, otherMarketPrice } from './pricing-calculator';

describe('calculate', () => {
  it('says "incl. GST" only once Sovafit is GST-registered', () => {
    expect(calculate(20, false, 'inr').per).toBe('a month');
    expect(calculate(20, false, 'inr', true).per).toBe('a month, incl. GST');
    expect(calculate(20, true, 'usd', true).per).toBe('a year');
  });
});

describe('otherMarketPrice', () => {
  it('shows the rupee price next to dollars, and dollars next to rupees, from the price book', () => {
    expect(otherMarketPrice(15, false, 'usd')).toBe('₹1,499 in India');
    expect(otherMarketPrice(30, false, 'usd')).toBe('₹1,999 in India');
    expect(otherMarketPrice(50, true, 'usd')).toBe('₹24,990 in India');
    expect(otherMarketPrice(15, false, 'inr')).toBe('$29 elsewhere');
  });
  it('is empty for the Free plan and above 50 clients', () => {
    expect(otherMarketPrice(5, false, 'usd')).toBe('');
    expect(otherMarketPrice(51, false, 'usd')).toBe('');
  });
});
