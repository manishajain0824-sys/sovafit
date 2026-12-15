import { describe, expect, it } from 'vitest';
import { financialYear, gstSplit, invoiceNumber, proRataRefund } from '../../src/billing/tax';

describe('gstSplit', () => {
  it('splits Rs1,499 (149900 paise) at 18% inclusive', () => {
    const s = gstSplit(149900);
    expect(s.taxableMinor).toBe(127034);
    expect(s.gstMinor).toBe(22866);
  });

  it.each([149900, 199900, 249900, 1499000, 1, 0, 118])('taxable + GST always equals the amount (%i)', (a) => {
    const s = gstSplit(a);
    expect(s.taxableMinor + s.gstMinor).toBe(a);
  });

  it('intra-state: CGST + SGST add to GST, no IGST', () => {
    const s = gstSplit(149900, 'intra');
    expect(s.cgstMinor + s.sgstMinor).toBe(s.gstMinor);
    expect(s.cgstMinor).toBeGreaterThan(0);
    expect(s.igstMinor).toBe(0);
  });

  it('inter-state: IGST only', () => {
    const s = gstSplit(149900, 'inter');
    expect(s.igstMinor).toBe(s.gstMinor);
    expect(s.cgstMinor + s.sgstMinor).toBe(0);
  });

  it('rejects negative or fractional amounts', () => {
    expect(() => gstSplit(-1)).toThrow();
    expect(() => gstSplit(1.5)).toThrow();
  });
});

describe('proRataRefund', () => {
  const paid = new Date('2026-12-01T00:00:00Z');
  const end = new Date('2027-12-01T00:00:00Z');
  const yearly = { interval: 'yearly' as const, amountMinor: 1499000, paidAt: paid, periodEnd: end };

  it('monthly plans are never refunded', () => {
    expect(proRataRefund({ ...yearly, interval: 'monthly', periodEnd: new Date('2027-01-01T00:00:00Z'), now: paid })).toBe(0);
  });

  it('yearly on day 0 refunds everything', () => {
    expect(proRataRefund({ ...yearly, now: paid })).toBe(1499000);
  });

  it('yearly on day 3 is pro-rata, rounded down', () => {
    const now = new Date('2026-12-04T00:00:00Z');
    expect(proRataRefund({ ...yearly, now })).toBe(Math.floor((1499000 * 362) / 365));
  });

  it('yearly at exactly 7 days is still refundable', () => {
    expect(proRataRefund({ ...yearly, now: new Date('2026-12-08T00:00:00Z') })).toBeGreaterThan(0);
  });

  it('yearly after 7 days refunds nothing', () => {
    expect(proRataRefund({ ...yearly, now: new Date('2026-12-08T00:00:01Z') })).toBe(0);
  });

  it('never exceeds the amount paid and never goes below zero', () => {
    expect(proRataRefund({ ...yearly, amountMinor: 1000, now: new Date('2026-11-01T00:00:00Z') })).toBe(1000);
    expect(proRataRefund({ ...yearly, amountMinor: 1000, periodEnd: paid, now: paid })).toBe(0);
    expect(proRataRefund({ ...yearly, now: new Date('2028-01-01T00:00:00Z'), paidAt: new Date('2028-01-01T00:00:00Z') })).toBe(0);
  });
});

describe('financialYear and invoiceNumber', () => {
  it('the Indian financial year runs April to March (IST)', () => {
    expect(financialYear(new Date('2026-12-14T00:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31T10:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31T19:00:00Z'))).toBe('2027-28');
  });

  it('a real number is SOV/26-27/000001 and fits the 16-character GST limit', () => {
    const n = invoiceNumber({ fy: '2026-27', seq: 1, test: false });
    expect(n).toBe('SOV/26-27/000001');
    expect(n.length).toBeLessThanOrEqual(16);
  });

  it('test numbers get the TST/ prefix and also fit 16 characters', () => {
    const n = invoiceNumber({ fy: '2026-27', seq: 42, test: true });
    expect(n).toBe('TST/26-27/000042');
    expect(n.length).toBeLessThanOrEqual(16);
  });

  it('rejects a bad sequence or year', () => {
    expect(() => invoiceNumber({ fy: '2026-27', seq: 0, test: false })).toThrow();
    expect(() => invoiceNumber({ fy: '2026-27', seq: 1.5, test: false })).toThrow();
    expect(() => invoiceNumber({ fy: '2026-27', seq: 1_000_000, test: false })).toThrow();
    expect(() => invoiceNumber({ fy: '26-27', seq: 1, test: false })).toThrow();
  });
});
