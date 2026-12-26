import { describe, expect, it } from 'vitest';
import { bmrSourceLines, calorieFigures, goalSavedNote, goalEdit, goalSavedLine, targetsInput, higherDaysCaption, intakeWords } from './client-calories';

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
    const f = { bmr: 1480, maintenance: 2150, weightKg: 68, unit: 'lb' as const, source: 'mifflin' as const, sourceDate: null, oldScanWeeks: null, weightMoved: false };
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

describe("Edit calories drawer logic", () => {
  it("Save needs a new, valid goal", () => {
    expect(goalEdit("1,900", 1900)).toEqual({ kcal: 1900, dirty: false, canSave: false });
    expect(goalEdit("2,000", 1900)).toEqual({ kcal: 2000, dirty: true, canSave: true });
    expect(goalEdit("", 1900)).toEqual({ kcal: null, dirty: true, canSave: false });
    expect(goalEdit("abc", null).canSave).toBe(false);
    expect(goalEdit("1800", null).canSave).toBe(true);
  });
  it("Save sends the goal and keeps her grams", () => {
    expect(targetsInput(2000, { protein: 140, carbs: 190, fat: 60 })).toEqual({ calories: "2000", protein: "140", carbs: "190", fat: "60" });
    expect(targetsInput(2000, { protein: null, carbs: null, fat: null })).toEqual({ calories: "2000" });
  });
});

describe('goalSavedNote (g)', () => {
  const zig = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 0, carbs: 0, fat: 0 } };
  const lin = { pattern: 'linear' as const };
  it('says "back to Linear" only for zigzag before and linear after', () => {
    expect(goalSavedNote(1400, 'Priya', zig, lin)).toBe('Goal saved: 1,400 kcal. Every day was recalculated. Priya’s own weekly plan is back to Linear.');
  });
  it('keeps the old line when the zigzag stays', () => {
    expect(goalSavedNote(1900, 'Priya', zig, zig)).toBe('Goal saved: 1,900 kcal. Every day was recalculated. Higher days stay.');
  });
  it('claims nothing when she was never on zigzag or the before is unknown', () => {
    expect(goalSavedNote(1900, 'Priya', lin, lin)).toBe('Goal saved: 1,900 kcal. Every day was recalculated.');
    expect(goalSavedNote(1900, 'Priya', null, lin)).toBe('Goal saved: 1,900 kcal. Every day was recalculated.');
    expect(goalSavedNote(1900, 'Priya', zig, null)).toBe('Goal saved: 1,900 kcal. Every day was recalculated.');
  });
});

describe('BMR source lines (Addendum 3)', () => {
  const scan = { date: d('2026-12-02'), bmrKcal: 1500, weightKg: 70, leanMassKg: null, bodyFatPct: null };
  const f = (over: object) => ({ bmr: 1500, maintenance: 1800, weightKg: 70, unit: 'kg' as const, source: 'mifflin' as const, sourceDate: d('2026-12-02'), oldScanWeeks: null, weightMoved: false, ...over });
  it('InBody, Katch-McArdle and Mifflin each get their source line', () => {
    expect(bmrSourceLines(f({ source: 'inbody' }))).toEqual(['Source: InBody scan · 2 Dec']);
    expect(bmrSourceLines(f({ source: 'katch' }))).toEqual(['Source: formula from lean mass · 2 Dec']);
    expect(bmrSourceLines(f({ source: 'mifflin', sourceDate: d('2026-12-18') }))).toEqual(['Source: formula from weight and height · weigh-in 18 Dec']);
    expect(bmrSourceLines(f({ source: 'none' }))).toEqual([]);
  });
  it('stale lines: old scan and weight moved', () => {
    expect(bmrSourceLines(f({ oldScanWeeks: 14 }))).toContain('The InBody scan is 14 weeks old, so this uses a formula until there is a new scan.');
    expect(bmrSourceLines(f({ weightMoved: true }))).toContain('Weight has moved more than 2 kg since the InBody scan, so this uses a formula until there is a new scan.');
  });
  it('calorieFigures flags a weight that moved since the scan', () => {
    const moved = calorieFigures({ ...base, scans: [scan], weighIns: [{ date: d('2026-12-20'), weightKg: 74 }] });
    expect(moved.weightMoved).toBe(true);
    const ok = calorieFigures({ ...base, scans: [scan], weighIns: [{ date: d('2026-12-20'), weightKg: 70.5 }] });
    expect(ok.weightMoved).toBe(false);
    expect(ok.source).toBe('inbody');
  });
});
