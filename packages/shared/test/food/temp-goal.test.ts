import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/dates/dates';
import { stretchTag, tempGoalOf, tempGoalOn, type TempGoal, type TempGoalDbRow } from '../../src/food/temp-goal';
import { dayTargetView, tempGoalLowestKcal, weekView, type WeekPlanRecord } from '../../src/food/week-view';

const MON = '2026-12-07';
const base = { calories: 1900, protein: 150, carbs: 200, fat: 66 };
const row = (over: Partial<TempGoalDbRow> = {}): TempGoalDbRow => ({
  starts_on: MON, ends_on: addDays(MON, 6), label: 'Holiday', calories: 2300, protein_g: '150.0', carbs_g: 200, fat_g: 66,
  pattern: 'linear', high_days: null, high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null, ...over,
});
const zz = (over: Partial<TempGoalDbRow> = {}) =>
  row({ pattern: 'zigzag', high_days: [6, 7], extra_protein_g: 0, extra_carbs_g: 60, extra_fat_g: 0, ...over });
const of = (r: TempGoalDbRow): TempGoal => tempGoalOf(r)!;
const normalZigzag: WeekPlanRecord = { effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [1], extra: { protein: 0, carbs: 60, fat: 0 } } };
const kcal = (temps: TempGoal[], day: string, o: { records?: WeekPlanRecord[]; training?: Set<string> | null; floor?: number } = {}) =>
  dayTargetView(base, o.records ?? [], day, o.training === undefined ? new Set() : o.training, temps);

describe('tempGoalOf', () => {
  it('reads linear and zigzag rows, numeric strings and a goal with calories only', () => {
    expect(of(row())).toEqual({ startsOn: MON, endsOn: '2026-12-13', label: 'Holiday', targets: { calories: 2300, protein: 150, carbs: 200, fat: 66 }, plan: { pattern: 'linear' } });
    expect(of(zz()).plan).toEqual({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 60, fat: 0 } });
    expect(of(zz({ high_days_from: 'scheduled' })).plan).toMatchObject({ highDaysFrom: 'scheduled' });
    expect(of(row({ protein_g: null, carbs_g: null, fat_g: null })).targets).toEqual({ calories: 2300, protein: null, carbs: null, fat: null });
    const noLabel = row();
    delete noLabel.label;
    expect(of(noLabel).label).toBeNull();
  });
  it('ignores a row it cannot read', () => {
    expect(tempGoalOf(row({ starts_on: 'soon' }))).toBeNull();
    expect(tempGoalOf(row({ ends_on: '2026-12-01' }))).toBeNull();
    expect(tempGoalOf(row({ calories: null }))).toBeNull();
    expect(tempGoalOf(zz({ high_days: [] }))).toBeNull();
    expect(tempGoalOf(row({ pattern: 'training_rest' }))).toBeNull();
  });
});

describe('the goal of a day in a temporary calorie week', () => {
  it('applies from the first to the last day; the normal goal is back the day after', () => {
    const t = [of(row())];
    expect(tempGoalOn(t, addDays(MON, -1))).toBeNull();
    expect([-1, 0, 6, 7].map((d) => kcal(t, addDays(MON, d)).targets?.calories)).toEqual([1900, 2300, 2300, 1900]);
    expect(kcal(t, MON).stretch).toEqual({ label: 'Holiday', endsOn: '2026-12-13' });
    expect(kcal(t, addDays(MON, 7))).not.toHaveProperty('stretch');
  });
  it('replaces the normal weekly plan, which is back afterwards', () => {
    const t = [of(row({ starts_on: addDays(MON, 1) }))];
    expect(kcal(t, MON, { records: [normalZigzag] }).kind).toBe('higher');
    expect(kcal(t, addDays(MON, 1), { records: [normalZigzag] })).toMatchObject({ kind: null, targets: { calories: 2300 } });
    expect(kcal(t, addDays(MON, 7), { records: [normalZigzag] }).kind).toBe('higher');
  });
  it('is never lifted to the minimum, and neither is a normal plan', () => {
    // 1,100 a day, +240 on Sat and Sun: Mon to Fri 1,004.
    const low = [of(zz({ calories: 1100 }))];
    expect([0, 1, 2, 3, 4, 5, 6].map((d) => kcal(low, addDays(MON, d)).targets?.calories)).toEqual([1004, 1004, 1004, 1004, 1004, 1340, 1340]);
    const normal = dayTargetView({ ...base, calories: 1210 }, [normalZigzag], addDays(MON, 1), new Set());
    expect(normal.targets!.calories).toBeLessThan(1200);
  });
  it('workout days: the first three of the whole week, as the database does; plain while the dates are unknown', () => {
    // The numbers of nutrition_temp_goals.test.sql: Tue, Thu, Fri, Sat scheduled, the stretch from Wed to the next Wed.
    const t = [of(zz({ starts_on: addDays(MON, 2), ends_on: addDays(MON, 9), calories: 1800, extra_carbs_g: 50, high_days_from: 'scheduled' }))];
    const training = new Set([1, 3, 4, 5].map((d) => addDays(MON, d)));
    expect([2, 3, 4, 5, 6, 7, 8, 9].map((d) => kcal(t, addDays(MON, d), { training }).targets?.calories)).toEqual([1650, 2000, 2000, 1650, 1650, 1800, 1800, 1800]);
    expect(kcal(t, addDays(MON, 3), { training: null })).toMatchObject({ kind: null, targets: { calories: 1800 } });
  });
  it('works without a known normal goal (its copy can be missing offline)', () => {
    expect(dayTargetView(null, [], MON, null, [of(row())]).targets?.calories).toBe(2300);
  });
});

describe('the week view with a stretch', () => {
  const view = (temps: TempGoal[], over: Partial<Parameters<typeof weekView>[0]> = {}) =>
    weekView({ base, records: [], day: MON, today: addDays(MON, 6), trainingDays: new Set(), kcalByDay: new Map([[MON, 1004], [addDays(MON, 1), 700]]), knownFrom: '2026-11-01', floor: 1200, temps, ...over });
  it('a low stretch: no "under your minimum" for eating what the coach set, and no promise of the minimum', () => {
    const w = view([of(zz({ calories: 1100 }))])!;
    expect(w.rows.slice(0, 3).map((r) => [r.target, r.status])).toEqual([[1004, 'on_track'], [1004, 'logged'], [1004, 'not_logged']]);
    expect(w).toMatchObject({ pattern: 'zigzag', planFrom: MON, floorHolds: false, weekTarget: 7700 });
  });
  it('a normal stretch keeps both', () => {
    const w = view([of(zz())])!;
    expect(w.floorHolds).toBe(true);
    expect(w.rows[1]!.status).toBe('below_floor');
  });
  it('only a Linear stretch and no weekly plan: no week card, as today', () => {
    expect(view([of(row())])).toBeNull();
  });
  it('a stretch from midweek: both goals in one week', () => {
    const w = view([of(row({ starts_on: addDays(MON, 3) }))], { records: [normalZigzag] })!;
    expect(w.rows.map((r) => r.target)).toEqual([2140, 1860, 1860, 2300, 2300, 2300, 2300]);
    expect(w).toMatchObject({ pattern: 'zigzag', planFrom: '2026-12-01' });
  });
  it('a zigzag stretch from Thursday and no weekly plan: Mon to Wed name it too, never "Linear"', () => {
    const t = [of(zz({ starts_on: addDays(MON, 3), ends_on: addDays(MON, 9) }))];
    for (const d of [0, 2, 3, 6]) expect(view(t, { day: addDays(MON, d) })).toMatchObject({ pattern: 'zigzag', planFrom: addDays(MON, 3) });
  });
  it('two stretches in one week: each day has its own goal, and the selected day names its own stretch', () => {
    const t = [of(zz({ ends_on: addDays(MON, 1) })), of(row({ starts_on: addDays(MON, 4), ends_on: addDays(MON, 6), calories: 2500 }))];
    const w = view(t)!;
    expect(w.rows.slice(2).map((r) => r.target)).toEqual([base.calories, base.calories, 2500, 2500, 2500]);
    expect(w).toMatchObject({ pattern: 'zigzag', planFrom: MON });
    // Between the two (no plan of its own) the zigzag one is why the card shows; on the Linear one, that one.
    expect(view(t, { day: addDays(MON, 2) })).toMatchObject({ pattern: 'zigzag', planFrom: MON });
    expect(view(t, { day: addDays(MON, 5) })).toMatchObject({ pattern: 'linear', planFrom: addDays(MON, 4) });
  });
});

describe('the lowest day of a stretch (the coach\'s warning)', () => {
  it('is the lowest dayTargetView of the stretch, over its own days only', () => {
    expect(tempGoalLowestKcal(of(row()))).toBe(2300);
    const all = of(zz({ calories: 1300 }));
    const days = Array.from({ length: 7 }, (_, i) => dayTargetView(null, [], addDays(MON, i), new Set(), [all]).targets!.calories!);
    expect(tempGoalLowestKcal(all)).toBe(Math.min(...days));
    // Only its higher days (Sat and Sun): no lower day exists, so nothing is under the average.
    const weekend = of(zz({ calories: 1300, starts_on: addDays(MON, 5), ends_on: addDays(MON, 6), high_days: [6, 7] }));
    expect(tempGoalLowestKcal(weekend)!).toBeGreaterThan(1300);
  });
  it('workout days: beside three of them (1,800 with 50 g carbs more: 1,650)', () => {
    expect(tempGoalLowestKcal(of(zz({ calories: 1800, extra_carbs_g: 50, high_days_from: 'scheduled' })))).toBe(1650);
  });
  it('workout days: rounds down as the database does when the kcal do not divide by 4 (+10 g fat at 1,267: 1,199)', () => {
    expect(tempGoalLowestKcal(of(zz({ calories: 1267, extra_carbs_g: 0, extra_fat_g: 10, high_days_from: 'scheduled' })))).toBe(1199);
  });
  it('workout days: the same as save_nutrition_temp_goal, average - ceil(extra kcal x 3 / 4), for many goals', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 500; i++) {
      const [calories, p, c, f] = [1200 + rnd(2500), rnd(31), 1 + rnd(80), rnd(21)];
      const t = of(zz({ calories, protein_g: 200, carbs_g: 300, fat_g: 100, extra_protein_g: p, extra_carbs_g: c, extra_fat_g: f, high_days_from: 'scheduled' }));
      expect(tempGoalLowestKcal(t), JSON.stringify({ calories, p, c, f })).toBe(calories - Math.ceil(((4 * p + 4 * c + 9 * f) * 3) / 4));
    }
  });
  it('null without the grams a zigzag needs', () => {
    expect(tempGoalLowestKcal(of(zz({ protein_g: null })))).toBeNull();
  });
});

describe('stretchTag', () => {
  it('names the stretch and its last day; without a label only the day; nothing outside one', () => {
    expect(stretchTag({ label: 'Holiday', endsOn: '2026-12-28' })).toBe('Holiday · until 28 Dec');
    expect(stretchTag({ label: null, endsOn: '2026-12-28' })).toBe('Until 28 Dec');
    expect(stretchTag(null)).toBeNull();
    expect(stretchTag(undefined)).toBeNull();
  });
});

describe('the week view with a weekly plan under the minimum', () => {
  it('no "under your minimum" for eating what the coach set, and no promise of the minimum', () => {
    const low: WeekPlanRecord = { effectiveFrom: MON, plan: { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 100, fat: 0 } } };
    const w = weekView({ base: { ...base, calories: 1300 }, records: [low], day: MON, today: addDays(MON, 3), trainingDays: new Set(), kcalByDay: new Map([[MON, 1140]]), knownFrom: '2026-11-01', floor: 1200 })!;
    expect(w.rows[0]).toMatchObject({ target: 1140, status: 'on_track' });
    expect(w.floorHolds).toBe(false);
  });
});
