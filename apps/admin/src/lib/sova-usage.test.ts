import { describe, expect, it } from 'vitest';
import { budgetState, coachTodayLabel, offSinceLabel, perUseLabel, readUsage, sovaUsageTable, usd, utcDayLabel, utcResetLabel, type SovaUsage } from './sova-usage';

const coach = (over: Partial<SovaUsage['coaches'][number]>): SovaUsage['coaches'][number] => ({
  coach_id: 'c1', name: 'Maya Ortiz', workspace_name: 'Ortiz Strength', is_test: false, sova_on: true, off_since: null,
  today: 0, month_uses: 0, month_micro_usd: 0, ...over,
});
const base: SovaUsage = {
  month: '2027-01-01', spent_micro_usd: 0, stopped: false, stopped_at: null, resets_at: '2027-02-01T00:00:00+00:00', today_uses: 0,
  limits: { coach_day: 120, global_day: 250, budget_micro_usd: 100_000_000, call_micro_usd: 20_000 }, coaches: [],
};

describe('money', () => {
  it('shows dollars and cents, or three places for one use', () => {
    expect(usd(18_400_000)).toBe('$18.40');
    expect(usd(0)).toBe('$0.00');
    expect(usd(99_990_000)).toBe('$99.99');
    expect(perUseLabel(18_400_000, 3148)).toBe('$0.006');
    expect(perUseLabel(86_200_000, 6933)).toBe('$0.012');
    expect(perUseLabel(0, 0)).toBe('—');
  });
});

describe('budgetState', () => {
  it('is ok under $80, near from $80, reached when Sova stopped', () => {
    expect(budgetState({ ...base, spent_micro_usd: 18_400_000 })).toEqual({ tone: 'ok', percent: 18, leftMicro: 81_600_000 });
    expect(budgetState({ ...base, spent_micro_usd: 80_000_000 }).tone).toBe('near');
    expect(budgetState({ ...base, spent_micro_usd: 86_200_000 })).toEqual({ tone: 'near', percent: 86, leftMicro: 13_800_000 });
    expect(budgetState({ ...base, spent_micro_usd: 99_990_000, stopped: true })).toEqual({ tone: 'reached', percent: 100, leftMicro: 10_000 });
  });
  it('never goes past 100% or below $0 left', () => {
    expect(budgetState({ ...base, spent_micro_usd: 100_500_000, stopped: true })).toMatchObject({ percent: 100, leftMicro: 0 });
  });
});

describe('sovaUsageTable', () => {
  const data: SovaUsage = {
    ...base, spent_micro_usd: 86_200_000, today_uses: 231,
    coaches: [
      coach({ coach_id: 'lena', name: 'Lena Park', month_uses: 95, month_micro_usd: 1_600_000 }),
      coach({ coach_id: 'sam', name: 'Sam Reyes', today: 120, month_uses: 2900, month_micro_usd: 33_100_000 }),
      coach({ coach_id: 'demo', name: 'Demo Coach', is_test: true, today: 0, month_uses: 200, month_micro_usd: 2_100_000 }),
      coach({ coach_id: 'maya', name: 'Maya Ortiz', today: 104, month_uses: 2600, month_micro_usd: 31_800_000 }),
    ],
  };
  it('sorts by cost, hides test accounts but keeps them in the totals, and shows removed coaches’ cost', () => {
    const t = sovaUsageTable(data, false);
    expect(t.rows.map((r) => r.coach_id)).toEqual(['sam', 'maya', 'lena']);
    expect(t.hiddenTest).toEqual({ uses: 200, micro: 2_100_000 });
    expect(t.removedMicro).toBe(86_200_000 - 33_100_000 - 31_800_000 - 1_600_000 - 2_100_000);
    expect(t.total).toEqual({ today: 231, uses: 5795, micro: 86_200_000 });
  });
  it('lists test accounts when shown, with no hidden line', () => {
    const t = sovaUsageTable(data, true);
    expect(t.rows.map((r) => r.coach_id)).toEqual(['sam', 'maya', 'demo', 'lena']);
    expect(t.hiddenTest).toBeNull();
  });
  it('has no removed line when nothing is missing', () => {
    expect(sovaUsageTable({ ...base, spent_micro_usd: 1_000, coaches: [coach({ month_micro_usd: 1_000 })] }, true).removedMicro).toBe(0);
  });
  it('is empty when nobody used Sova this month', () => {
    const t = sovaUsageTable({ ...base, coaches: [coach({ name: 'Demo Coach', is_test: true })] }, true);
    expect(t.empty).toBe(true);
    expect(t.onNames).toEqual(['Demo Coach']);
  });
});

describe('words', () => {
  it('labels today per coach on the Coaches page', () => {
    expect(coachTodayLabel(38, 120)).toEqual({ text: '38 uses today', atLimit: false });
    expect(coachTodayLabel(1, 120)).toEqual({ text: '1 use today', atLimit: false });
    expect(coachTodayLabel(120, 120)).toEqual({ text: '120 uses today', atLimit: true });
  });
  it('writes UTC dates as drawn', () => {
    expect(utcDayLabel(new Date('2027-01-18T23:30:00Z'))).toBe('Mon 18 Jan 2027');
    expect(utcResetLabel('2027-02-01T00:00:00+00:00')).toBe('1 Feb, 00:00 UTC');
    expect(offSinceLabel('2027-01-09T15:00:00Z')).toBe('Sova off since 9 Jan');
    expect(offSinceLabel(null)).toBe('Sova off');
  });
  it('reads the database answer, or null when it is not one', () => {
    expect(readUsage(base)).toEqual(base);
    expect(readUsage(null)).toBeNull();
    expect(readUsage({ coaches: 'x' })).toBeNull();
  });
});
