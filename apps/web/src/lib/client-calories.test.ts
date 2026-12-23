import { describe, expect, it } from 'vitest';
import { calorieFigures, goalSavedLine, higherDaysCaption, intakeWords } from './client-calories';

const d = (s: string) => s;
const base = { scans: [], weighIns: [{ date: d('2026-12-20'), weightKg: 70 }], profile: { heightCm: 165, age: 30, sex: 'female' as const, bodyFatPct: null, leanMassKg: null }, baseFactor: 1.2, today: d('2026-12-22'), units: 'lb' as const };

describe('client calories card figures', () => {
  it('works BMR, maintenance and weight from the shared functions', () => {
    const f = calorieFigures(base);
    expect(f.bmr).toBeGreaterThan(1000);
    expect(f.maintenance).toBe(Math.round((f.bmr as number) * 1.2));
    expect(f.weightKg).toBe(70);
    expect(f.unit).toBe('lb');
  });
  it('no BMR on file gives nulls and no words', () => {
    const f = calorieFigures({ ...base, weighIns: [], profile: null });
    expect(f.bmr).toBeNull();
    expect(f.maintenance).toBeNull();
    expect(intakeWords(1900, f)).toBeNull();
  });
  it('At this intake words and the below-minimum warning', () => {
    const f = { bmr: 1480, maintenance: 2150, weightKg: 68, unit: 'lb' as const };
    expect(intakeWords(1900, f)?.weekly).toBe('≈ 0.5 lb lost a week');
    expect(intakeWords(1900, f)?.chip).toBe('−250');
    expect(intakeWords(1100, f)?.warnings.join(' ')).toContain('Below the 1,200 kcal minimum. You can still save it.');
  });
  it('Goal saved line', () => expect(goalSavedLine(2000)).toBe('Goal saved: 2,000 kcal. Every day was recalculated. Higher days stay.'));
});

describe("higherDaysCaption", () => {
  it("names the days in order", () => expect(higherDaysCaption([7, 6])).toBe("Higher days Sat + Sun"));
  it("none gives null", () => expect(higherDaysCaption([])).toBeNull());
});
