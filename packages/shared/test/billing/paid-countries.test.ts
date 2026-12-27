import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PAID_PLAN_BLOCKED_COUNTRIES, canBuyPaidPlan } from '../../src/index';

const MIGRATION = fileURLToPath(new URL('../../../../supabase/migrations/20261224235000_billing_renewal_consent.sql', import.meta.url));

describe('canBuyPaidPlan', () => {
  // The same cases as supabase/tests/billing_renewal_consent.test.sql.
  it.each([
    ['IN', 'inr', true],
    ['IN', 'usd', true],
    ['US', 'usd', true],
    ['AE', 'usd', true],
    ['CH', 'usd', true],
    ['FR', 'usd', false],
    ['FR', 'inr', false],
    ['GB', 'usd', false],
    ['NO', 'usd', false],
    ['RE', 'usd', false],
    [' fr ', 'inr', false],
    [null, 'inr', true],
    [null, 'usd', false],
    ['', 'usd', false],
    ['XX', 'inr', true],
    ['XX', 'usd', false],
    ['T1', 'usd', false],
  ] as const)('%s on %s: %s', (country, market, allowed) => expect(canBuyPaidPlan(country, market)).toBe(allowed));

  it('the database has the same list', () => {
    const body = /function private\.billing_blocked_countries\(\)[\s\S]*?array\[([\s\S]*?)\]/.exec(readFileSync(MIGRATION, 'utf8'));
    const db = [...(body?.[1] ?? '').matchAll(/'([A-Z]{2})'/g)].map((m) => m[1]);
    expect(db).toHaveLength(38);
    expect(new Set(db).size).toBe(38);
    expect([...db].sort()).toEqual([...PAID_PLAN_BLOCKED_COUNTRIES].sort());
  });
});
