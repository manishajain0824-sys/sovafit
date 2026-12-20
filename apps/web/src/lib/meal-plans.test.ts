import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: vi.fn() }));

import { earliestToday, onPlanNow } from './meal-plans';

// 19 Dec 2026, 20:00 UTC = 20 Dec, 01:30 in India: UTC's date is still the 19th.
const NOW = new Date('2026-12-19T20:00:00Z');

describe('earliestToday', () => {
  it('is the date at UTC-12, the earliest today anywhere', () => {
    expect(earliestToday(NOW)).toBe('2026-12-19');
    expect(earliestToday(new Date('2026-12-19T05:00:00Z'))).toBe('2026-12-18');
  });
});

describe('onPlanNow', () => {
  const row = { client_id: 'c1', ends_on: '2026-12-19' };

  it("drops a plan that ended yesterday on an India client's clock, though UTC still says today", () => {
    expect(onPlanNow([row], new Map([['c1', 'Asia/Kolkata']]), [], NOW)).toEqual([]);
  });

  it("falls back to the coach's zone when the client has none (UTC is the column default)", () => {
    expect(onPlanNow([row], new Map([['c1', 'UTC']]), ['Asia/Kolkata'], NOW)).toEqual([]);
    expect(onPlanNow([row], new Map([['c1', null]]), ['America/Los_Angeles'], NOW)).toEqual([row]);
  });

  it('keeps a plan whose last day is today on the client clock', () => {
    expect(onPlanNow([{ client_id: 'c1', ends_on: '2026-12-20' }], new Map([['c1', 'Asia/Kolkata']]), [], NOW)).toHaveLength(1);
    expect(onPlanNow([row], new Map([['c1', 'America/New_York']]), [], NOW)).toEqual([row]);
  });
});
