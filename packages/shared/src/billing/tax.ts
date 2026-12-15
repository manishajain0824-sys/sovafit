// GST split, pro-rata refund and invoice numbers (billing plan §1.6, §1.8). Amounts are minor units (paise / cents).
// Place of supply and the invoice format are pending the CA; test numbers carry a TEST/ prefix until then.

export type IntervalCode = 'monthly' | 'yearly';
export type PlaceOfSupply = 'intra' | 'inter';

export const GST_PERCENT = 18;
export const REFUND_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

function assertMinor(n: number): void {
  if (!Number.isInteger(n) || n < 0) throw new Error('amount must be a non-negative whole number of minor units');
}

export type GstSplit = {
  taxableMinor: number;
  gstMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
};

/** Prices include GST: taxable = round(amount / 1.18), GST = the rest. Intra-state splits 9 + 9, inter-state is IGST. */
export function gstSplit(amountMinor: number, supply: PlaceOfSupply = 'intra'): GstSplit {
  assertMinor(amountMinor);
  const taxableMinor = Math.round((amountMinor * 100) / (100 + GST_PERCENT));
  const gstMinor = amountMinor - taxableMinor;
  if (supply === 'inter') return { taxableMinor, gstMinor, cgstMinor: 0, sgstMinor: 0, igstMinor: gstMinor };
  const cgstMinor = Math.floor(gstMinor / 2);
  return { taxableMinor, gstMinor, cgstMinor, sgstMinor: gstMinor - cgstMinor, igstMinor: 0 };
}

/**
 * Refund policy: monthly plans are not refunded; yearly plans are refunded pro-rata (unused time, rounded down)
 * when asked within 7 days of payment.
 */
export function proRataRefund(input: {
  interval: IntervalCode;
  amountMinor: number;
  paidAt: Date;
  periodEnd: Date;
  now: Date;
}): number {
  assertMinor(input.amountMinor);
  if (input.interval !== 'yearly') return 0;
  const since = input.now.getTime() - input.paidAt.getTime();
  if (since > REFUND_WINDOW_DAYS * DAY_MS) return 0;
  const total = input.periodEnd.getTime() - input.paidAt.getTime();
  if (total <= 0) return 0;
  const unused = Math.min(Math.max(input.periodEnd.getTime() - input.now.getTime(), 0), total);
  // BigInt: amount x milliseconds can pass 2^53.
  return Number((BigInt(input.amountMinor) * BigInt(unused)) / BigInt(total));
}

/** Indian financial year (April to March, India time) as '2026-27'. */
export function financialYear(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${start}-${String(start + 1).slice(2)}`;
}

/** SOV/26-27/000001 (16 characters, the GST limit). Test invoices: TEST/26-27/000001. */
export function invoiceNumber(input: { fy: string; seq: number; test: boolean }): string {
  if (!/^\d{4}-\d{2}$/.test(input.fy)) throw new Error('financial year must look like 2026-27');
  if (!Number.isInteger(input.seq) || input.seq < 1 || input.seq > 999_999) throw new Error('invoice sequence out of range');
  return `${input.test ? 'TEST' : 'SOV'}/${input.fy.slice(2)}/${String(input.seq).padStart(6, '0')}`;
}
