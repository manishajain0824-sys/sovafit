import { describe, expect, it } from 'vitest';
import { findBannedWord } from '../../src/food/day-feedback';
import { addDays } from '../../src/dates/dates';
import {
  DAY_STATUS_LABELS,
  clientFloorKcal,
  dayTargetView,
  kcalByDay,
  planOn,
  weekPlanRecordOf,
  weekView,
  type WeekPlanDbRow,
  type WeekPlanRecord,
} from '../../src/food/week-view';

const base = { calories: 2000, protein: 150, carbs: 200, fat: 66 };
// Mon 7 Dec 2026 .. Sun 13 Dec 2026
const MON = '2026-12-07';
const zigzag: WeekPlanRecord = { effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5, 6], extra: { protein: 0, carbs: 60, fat: 10 } } };
const trainRest: WeekPlanRecord = {
  effectiveFrom: '2026-12-01',
  plan: { pattern: 'training_rest', train: { protein: 0, carbs: 40, fat: 0 }, rest: { protein: 0, carbs: -40, fat: 0 } },
};

const row = (over: Partial<WeekPlanDbRow>): WeekPlanDbRow => ({
  effective_from: '2026-12-01',
  pattern: 'linear',
  high_days: null,
  extra_protein_g: null,
  extra_carbs_g: null,
  extra_fat_g: null,
  train_protein_g: null,
  train_carbs_g: null,
  train_fat_g: null,
  rest_protein_g: null,
  rest_carbs_g: null,
  rest_fat_g: null,
  training_calories: null,
  training_protein_g: null,
  training_carbs_g: null,
  training_fat_g: null,
  rest_calories: null,
  rest_override_protein_g: null,
  rest_override_carbs_g: null,
  rest_override_fat_g: null,
  ...over,
});

describe('weekPlanRecordOf', () => {
  it('reads zigzag and training / rest rows (numeric strings too)', () => {
    expect(weekPlanRecordOf(row({ pattern: 'zigzag', high_days: [5, 6], extra_protein_g: '0', extra_carbs_g: 60, extra_fat_g: '10.0' }))).toEqual(zigzag);
    const tr = weekPlanRecordOf(
      row({ pattern: 'training_rest', train_protein_g: 0, train_carbs_g: 40, train_fat_g: 0, rest_protein_g: 0, rest_carbs_g: -40, rest_fat_g: 0, rest_calories: 1800, rest_override_protein_g: 150, rest_override_carbs_g: 160, rest_override_fat_g: 60 }),
    );
    expect(tr?.plan).toEqual({ ...trainRest.plan, overrides: { rest: { calories: 1800, protein: 150, carbs: 160, fat: 60 } } });
  });
  it('linear, unknown or broken rows', () => {
    expect(weekPlanRecordOf(row({}))?.plan).toEqual({ pattern: 'linear' });
    expect(weekPlanRecordOf(row({ pattern: 'other' }))).toBeNull();
    expect(weekPlanRecordOf(row({ pattern: 'zigzag', high_days: null }))).toBeNull();
    expect(weekPlanRecordOf(row({ effective_from: 'nope' }))).toBeNull();
  });
});

describe('planOn', () => {
  const later: WeekPlanRecord = { effectiveFrom: '2026-12-10', plan: { pattern: 'linear' } };
  it('the newest plan starting on or before the day; none = Linear', () => {
    expect(planOn([], MON)).toEqual({ pattern: 'linear' });
    expect(planOn([later, zigzag], '2026-11-30')).toEqual({ pattern: 'linear' });
    expect(planOn([later, zigzag], '2026-12-09')).toBe(zigzag.plan);
    expect(planOn([zigzag, later], '2026-12-10')).toBe(later.plan);
  });
});

describe('clientFloorKcal', () => {
  it('1,200 or the coach minimum when higher', () => {
    expect(clientFloorKcal(null)).toBe(1200);
    expect(clientFloorKcal(1000)).toBe(1200);
    expect(clientFloorKcal(1400)).toBe(1400);
  });
});

describe('dayTargetView', () => {
  it('no plan: exactly the base targets, no day kind (today unchanged)', () => {
    expect(dayTargetView(base, [], MON, new Set(), 1200)).toEqual({ targets: base, kind: null, floorApplied: false, highSource: null });
    expect(dayTargetView(base, [{ effectiveFrom: '2026-12-01', plan: { pattern: 'linear' } }], MON, null, 1200).targets).toBe(base);
  });
  it('no targets or part targets: unchanged', () => {
    expect(dayTargetView(null, [zigzag], MON, null, 1200)).toEqual({ targets: null, kind: null, floorApplied: false, highSource: null });
    const part = { calories: 2000, protein: null, carbs: null, fat: null };
    expect(dayTargetView(part, [zigzag], MON, null, 1200).targets).toBe(part);
  });
  it('zigzag higher and lower days', () => {
    const fri = dayTargetView(base, [zigzag], '2026-12-11', null, 1200);
    expect(fri.kind).toBe('higher');
    expect(fri.targets?.carbs).toBe(260);
    expect(dayTargetView(base, [zigzag], MON, null, 1200).kind).toBe('lower');
  });
  it('training / rest follows the calendar, and keeps the base while the calendar is unknown', () => {
    expect(dayTargetView(base, [trainRest], MON, new Set([MON]), 1200).kind).toBe('training');
    expect(dayTargetView(base, [trainRest], MON, new Set(), 1200).kind).toBe('rest');
    expect(dayTargetView(base, [trainRest], MON, null, 1200)).toEqual({ targets: base, kind: null, floorApplied: false, highSource: null });
  });
  it('a broken plan never throws: base targets', () => {
    const bad: WeekPlanRecord = { effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5], extra: { protein: Number.NaN, carbs: 0, fat: 0 } } };
    expect(dayTargetView(base, [bad], MON, null, 1200).targets).toBe(base);
  });
  it('the floor lifts a low day', () => {
    const low = { calories: 1250, protein: 100, carbs: 100, fat: 40 };
    const v = dayTargetView(low, [trainRest], MON, new Set(), 1200);
    expect(v.targets?.calories).toBe(1200);
    expect(v.floorApplied).toBe(true);
  });
});

describe('kcalByDay', () => {
  it('sums kcal per day; a day with meals but no kcal is logged with no number', () => {
    const m = kcalByDay([
      { eatenOn: MON, macros: { calories: 500, protein: null, carbs: null, fat: null } },
      { eatenOn: MON, macros: { calories: 300, protein: null, carbs: null, fat: null } },
      { eatenOn: '2026-12-08', macros: { calories: null, protein: 20, carbs: null, fat: null } },
    ]);
    expect(m.get(MON)).toBe(800);
    expect(m.has('2026-12-08')).toBe(true);
    expect(m.get('2026-12-08')).toBeNull();
    expect(m.has('2026-12-09')).toBe(false);
  });
});

describe('weekView', () => {
  const today = '2026-12-11'; // Fri
  const eaten = new Map<string, number | null>([
    [MON, 1872],
    ['2026-12-08', 2140],
    ['2026-12-10', 1100],
    [today, 1420],
  ]);
  const args = { base, records: [zigzag], day: today, today, trainingDays: null, kcalByDay: eaten, knownFrom: '2026-10-01', floor: 1200 };

  it('null with no plan in the week (the Food tab stays as it is)', () => {
    expect(weekView({ ...args, records: [] })).toBeNull();
    expect(weekView({ ...args, base: null })).toBeNull();
    expect(weekView({ ...args, records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'linear' } }] })).toBeNull();
  });

  it('seven rows Mon-Sun with each day\'s own target, kind and status', () => {
    const v = weekView(args)!;
    expect(v.monday).toBe(MON);
    expect(v.pattern).toBe('zigzag');
    expect(v.rows.map((r) => r.date)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(MON, i)));
    expect(v.rows.map((r) => r.kind)).toEqual(['lower', 'lower', 'lower', 'lower', 'higher', 'higher', 'lower']);
    // Mon 1,872 vs lower target: on track; Tue 2,140 vs lower: logged (no over / under judgement yet); Wed not logged;
    // Thu 1,100 under the floor; Fri today; Sat / Sun upcoming.
    expect(v.rows.map((r) => r.status)).toEqual(['on_track', 'logged', 'not_logged', 'below_floor', 'today', 'upcoming', 'upcoming']);
    expect(v.rows[2]!.eaten).toBeNull();
    expect(v.weekTarget).toBe(14000);
    expect(v.loggedSoFar).toBe(1872 + 2140 + 1100 + 1420);
    expect(v.daysLogged).toBe(4);
    expect(v.daysSoFar).toBe(5);
  });

  it('days before the kept history are unknown, not "Not logged"', () => {
    const v = weekView({ ...args, knownFrom: '2026-12-09' })!;
    expect(v.rows[0]!.status).toBe('unknown');
    expect(v.rows[2]!.status).toBe('not_logged');
  });

  it('a plan starting mid-week: earlier days use the base (Linear) and say so', () => {
    const v = weekView({ ...args, records: [{ ...zigzag, effectiveFrom: '2026-12-10' }] })!;
    expect(v.rows[0]!.kind).toBe('standard');
    expect(v.rows[0]!.target).toBe(2000);
    expect(v.planFrom).toBe('2026-12-10');
  });

  it('a past week is judged against that week', () => {
    const v = weekView({ ...args, day: '2026-12-02' })!;
    expect(v.monday).toBe('2026-11-30');
    expect(v.rows.every((r) => r.status !== 'today' && r.status !== 'upcoming')).toBe(true);
  });

  it('labels use safe words', () => {
    for (const t of Object.values(DAY_STATUS_LABELS)) expect(findBannedWord(t)).toBeNull();
  });
});
