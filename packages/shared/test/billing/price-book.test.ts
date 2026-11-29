import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GYM_PLANS, PRICE_TIERS, YEARLY_MONTHS, formatPrice, tierForClients } from '../../src/index';

// billing_tiers (price book 1) is seeded by this migration. The website's price list must match it exactly.
const MIGRATION = fileURLToPath(new URL('../../../../supabase/migrations/20261130000100_billing_tables.sql', import.meta.url));

type Seeded = { code: string; market: string; monthly: number; clientLimit: number };

/** The paid rows of the seed's `values (...)` list, and the Free rows (client limit only). */
function seeded(sql: string): { paid: Seeded[]; free: { market: string; clientLimit: number }[]; factor: number } {
  const paid = [...sql.matchAll(/\('(solo|pro|studio)',\s*'(usd|inr)',\s*(\d+),\s*(\d+),\s*\d+\)/g)].map((m) => ({
    code: m[1]!, market: m[2]!, monthly: Number(m[3]), clientLimit: Number(m[4]),
  }));
  const free = [...sql.matchAll(/\('free',\s*'(usd|inr)',\s*null,\s*0,\s*(\d+),/g)].map((m) => ({ market: m[1]!, clientLimit: Number(m[2]) }));
  const factor = /\('year',\s*(\d+),/.exec(sql);
  if (!factor) throw new Error('yearly factor not found in the billing migration');
  return { paid, free, factor: Number(factor[1]) };
}

describe('price book matches billing_tiers (price book 1)', () => {
  const db = seeded(readFileSync(MIGRATION, 'utf8'));

  it('has the same paid tiers, prices and client limits', () => {
    expect(db.paid).toHaveLength(6);
    const ours = PRICE_TIERS.filter((t) => t.code !== 'free').flatMap((t) =>
      (['usd', 'inr'] as const).map((market) => ({ code: t.code, market, monthly: t.monthlyMinor[market], clientLimit: t.clientLimit })),
    );
    const key = (r: Seeded) => `${r.code}:${r.market}`;
    expect([...ours].sort((a, b) => key(a).localeCompare(key(b)))).toEqual([...db.paid].sort((a, b) => key(a).localeCompare(key(b))));
  });

  it('has the same Free limit and yearly factor', () => {
    const free = PRICE_TIERS.find((t) => t.code === 'free')!;
    expect(db.free.map((f) => f.clientLimit)).toEqual([free.clientLimit, free.clientLimit]);
    expect(free.monthlyMinor).toEqual({ usd: 0, inr: 0 });
    expect(db.factor).toBe(YEARLY_MONTHS);
  });
});

describe('tierForClients', () => {
  it('picks the smallest tier that fits, and null above 50', () => {
    expect(tierForClients(1)?.code).toBe('free');
    expect(tierForClients(5)?.code).toBe('free');
    expect(tierForClients(6)?.code).toBe('solo');
    expect(tierForClients(30)?.code).toBe('pro');
    expect(tierForClients(50)?.code).toBe('studio');
    expect(tierForClients(51)).toBeNull();
  });
});

describe('formatPrice', () => {
  it('drops whole decimals, keeps cents, and groups rupees the Indian way', () => {
    expect(formatPrice(2900, 'usd')).toBe('$29');
    expect(formatPrice(29000, 'usd')).toBe('$290');
    expect(formatPrice(24167, 'usd')).toBe('$241.67');
    expect(formatPrice(0, 'usd')).toBe('$0');
    expect(formatPrice(149900, 'inr')).toBe('₹1,499');
    expect(formatPrice(14990000, 'inr')).toBe('₹1,49,900');
    expect(formatPrice(124917, 'inr')).toBe('₹1,249');
  });
  it('gym plans are priced in both markets', () => {
    expect(GYM_PLANS.map((g) => formatPrice(g.monthlyMinor.usd, 'usd'))).toEqual(['$119', '$219', '$299']);
    expect(GYM_PLANS.map((g) => formatPrice(g.monthlyMinor.inr, 'inr'))).toEqual(['₹3,499', '₹6,499', '₹9,999']);
  });
});
