import { describe, expect, it } from 'vitest';
import {
  CARDIO_MET,
  DAY_KCAL_CAP,
  DEFAULT_BASE_FACTOR,
  SCAN_STALE_KG,
  SCAN_STALE_WEEKS,
  SESSION_KCAL_CAP,
  STRENGTH_MET,
  bmrForDay,
  cardioMet,
  dayBurn,
  dayExpenditure,
  extraWorkoutDays,
  isExtraWorkoutDay,
  normalizeFeel,
  plannedVsDone,
  sessionBurn,
  sessionMinutes,
  strengthMet,
  tonnageKg,
  volumeFactor,
  weekEnergy,
  type ExtraDayLog,
  type ScanForEnergy,
  type SessionInput,
} from '../../src/nutrition/energy';
import { katchMcArdle, mifflinStJeor } from '../../src/nutrition/macro-calculator';
import type { WeekPlan } from '../../src/food/week-plan';

const T0 = '2026-12-14T09:00:00Z';
const at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();
const noVolume = { strengthSets: [], cardioSets: [] };
const session = (o: Partial<SessionInput> = {}): SessionInput => ({
  weightKg: 70,
  startedAt: T0,
  finishedAt: at(60),
  feel: 3,
  ...noVolume,
  ...o,
});

describe('constants and MET tables (Compendium 2024 anchors)', () => {
  it('uses the published anchors 3.5 / 5.0 / 6.0 and the plan defaults', () => {
    expect(STRENGTH_MET[1]).toBe(3.5);
    expect(STRENGTH_MET[3]).toBe(5.0);
    expect(STRENGTH_MET[5]).toBe(6.0);
    expect(Object.values(STRENGTH_MET)).toEqual([3.5, 4.5, 5.0, 5.5, 6.0]);
    expect(Object.values(CARDIO_MET)).toEqual([4, 5, 6, 8, 10]);
    expect(DEFAULT_BASE_FACTOR).toBe(1.2);
    expect(SCAN_STALE_WEEKS).toBe(8);
    expect(SCAN_STALE_KG).toBe(2);
  });
  it('maps feel, missing and bad values to the middle', () => {
    expect(strengthMet(1)).toBe(3.5);
    expect(strengthMet(5)).toBe(6);
    for (const bad of [null, undefined, 0, 6, 2.5, NaN]) {
      expect(strengthMet(bad)).toBe(5);
      expect(normalizeFeel(bad).given).toBe(false);
    }
    expect(normalizeFeel(4)).toEqual({ feel: 4, given: true });
  });
});

describe('sessionMinutes', () => {
  it('is finish minus start', () => {
    expect(sessionMinutes({ startedAt: T0, finishedAt: at(45) })).toEqual({
      minutes: 45,
      estimated: false,
      clamped: false,
    });
  });
  it('clamps to 10..150 and says so', () => {
    expect(sessionMinutes({ startedAt: T0, finishedAt: at(3) })).toMatchObject({
      minutes: 10,
      clamped: true,
    });
    expect(sessionMinutes({ startedAt: T0, finishedAt: at(400) })).toMatchObject({ minutes: 150, clamped: true });
    expect(sessionMinutes({ startedAt: T0, finishedAt: at(-5) })).toMatchObject({ minutes: 10, clamped: true });
  });
  it('missing finish falls to the minimum', () => {
    expect(sessionMinutes({ startedAt: T0, finishedAt: null }).minutes).toBe(10);
  });
  it('auto-finished uses first-to-last set + 5 min, marked estimated', () => {
    const r = sessionMinutes({
      startedAt: T0,
      finishedAt: at(600),
      autoFinished: true,
      firstSetAt: at(5),
      lastSetAt: at(50),
    });
    expect(r).toEqual({ minutes: 50, estimated: true, clamped: false });
  });
  it('auto-finished without set times falls back to start/finish', () => {
    const r = sessionMinutes({
      startedAt: T0,
      finishedAt: at(40),
      autoFinished: true,
    });
    expect(r).toMatchObject({ minutes: 40, estimated: true });
  });
});

describe('volumeFactor', () => {
  it('is 1 with no load, no weight or no minutes', () => {
    expect(volumeFactor(0, 70, 45)).toBe(1);
    expect(volumeFactor(1000, 0, 45)).toBe(1);
    expect(volumeFactor(1000, 70, 0)).toBe(1);
    expect(
      tonnageKg([
        { weightKg: null, reps: 10 },
        { weightKg: 0, reps: 10 },
        { weightKg: 20, reps: null },
      ]),
    ).toBe(0);
  });
  it('is 1 at the reference density and moves 0.15 per doubling', () => {
    expect(volumeFactor(0.5 * 70 * 60, 70, 60)).toBeCloseTo(1, 10);
    expect(volumeFactor(1.0 * 70 * 60 * 0.9, 70, 60)).toBeGreaterThan(1);
    expect(volumeFactor(0.25 * 70 * 60, 70, 60)).toBeCloseTo(0.85, 10);
  });
  it('is bounded to 0.85..1.15', () => {
    expect(volumeFactor(1e9, 70, 60)).toBe(1.15);
    expect(volumeFactor(0.001, 70, 60)).toBe(0.85);
  });
  it('sums weight x reps', () => {
    expect(
      tonnageKg([
        { weightKg: 50, reps: 10 },
        { weightKg: 20, reps: 5 },
      ]),
    ).toBe(600);
  });
});

describe('cardioMet', () => {
  it('walking: 5 km/h level = 83.3 m/min -> (0.1 x 83.33 + 3.5) / 3.5', () => {
    expect(cardioMet({ durationS: 3600, distanceM: 5000 }, 3)).toBeCloseTo((8.3333 + 3.5) / 3.5, 3);
  });
  it('walking with grade adds 1.8 x S x grade', () => {
    // 5 km/h, 10% grade: 0.1x83.33 + 1.8x83.33x0.10 + 3.5 = 8.333 + 15 + 3.5 = 26.83 -> 7.67 MET
    expect(cardioMet({ durationS: 3600, distanceM: 5000, gradePct: 10 }, 3)).toBeCloseTo(26.8333 / 3.5, 3);
  });
  it('running: 10 km/h = 166.7 m/min -> (0.2 x 166.67 + 3.5) / 3.5 = 10.57', () => {
    expect(cardioMet({ durationS: 3600, distanceM: 10000 }, 3)).toBeCloseTo(36.8333 / 3.5, 3);
  });
  it('running with 5% grade adds 0.9 x S x grade', () => {
    // 8 km/h = 133.33 m/min, 5%: 26.667 + 0.9 x 133.33 x 0.05 + 3.5 = 36.167 -> 10.33 MET
    expect(cardioMet({ durationS: 3600, distanceM: 8000, gradePct: 5 }, 3)).toBeCloseTo(36.1667 / 3.5, 3);
    expect(cardioMet({ durationS: 3600, distanceM: 10000, gradePct: 5 }, 3)).toBe(12);
  });
  it('switches at 6 km/h (100 m/min)', () => {
    expect(cardioMet({ durationS: 600, distanceM: 1000 }, 3)).toBeCloseTo(13.5 / 3.5, 3);
    expect(cardioMet({ durationS: 599, distanceM: 1000 }, 3)).toBeGreaterThan(cardioMet({ durationS: 600, distanceM: 1000 }, 3) + 0.5);
  });
  it('clamps to 2..12', () => {
    expect(cardioMet({ durationS: 3600, distanceM: 100 }, 3)).toBe(2);
    expect(cardioMet({ durationS: 3600, distanceM: 30000 }, 3)).toBe(12);
  });
  it('time only uses the effort table, missing feel is the middle', () => {
    expect(cardioMet({ durationS: 600 }, 1)).toBe(4);
    expect(cardioMet({ durationS: 600 }, 5)).toBe(10);
    expect(cardioMet({ durationS: 600 }, null)).toBe(6);
    expect(cardioMet({ durationS: 600, distanceM: 0 }, 4)).toBe(8);
  });
});

describe('sessionBurn', () => {
  it('each strength MET row, hand worked: (MET - 1) x 70 kg x 1 h, no loaded sets', () => {
    // 2.5 x 70 = 175 -> 180 (rounded to 10); 3.5 x 70 = 245 -> 250 (JS rounds .5 up); 4 x 70 = 280; 4.5 x 70 = 315 -> 320; 5 x 70 = 350
    expect([1, 2, 3, 4, 5].map((f) => sessionBurn(session({ feel: f })).kcal)).toEqual([180, 250, 280, 320, 350]);
  });
  it('missing feel = Good and flagged', () => {
    const r = sessionBurn(session({ feel: null }));
    expect(r.kcal).toBe(280);
    expect(r.flags).toContain('effort_not_given');
  });
  it('scales with body weight and time', () => {
    expect(sessionBurn(session({ weightKg: 90, finishedAt: at(30), feel: 5 })).kcal).toBe(230); // 5 x 90 x .5 = 225 -> 230
  });
  it('a dense heavy session scores higher than a light one at the same rating, within +-15%', () => {
    const heavy = sessionBurn(session({ strengthSets: [{ weightKg: 100, reps: 500 }] }));
    const light = sessionBurn(session({ strengthSets: [{ weightKg: 1, reps: 1 }] }));
    expect(heavy.kcal).toBe(Math.round((4 * 70 * 1.15) / 10) * 10);
    expect(light.kcal).toBe(Math.round((4 * 70 * 0.85) / 10) * 10);
  });
  it('no weight gives no estimate', () => {
    expect(sessionBurn(session({ weightKg: null }))).toMatchObject({
      kcal: null,
      flags: ['no_weight'],
    });
    expect(sessionBurn(session({ weightKg: 0 })).kcal).toBeNull();
  });
  it('flags estimated and clamped time', () => {
    const r = sessionBurn(
      session({
        autoFinished: true,
        finishedAt: at(900),
        firstSetAt: at(0),
        lastSetAt: at(55),
      }),
    );
    expect(r.minutes).toBe(60);
    expect(r.flags).toContain('time_estimated');
    expect(sessionBurn(session({ finishedAt: at(2) })).flags).toContain('time_clamped');
  });
  it('takes cardio time out of strength minutes and scores it separately', () => {
    // 60 min, feel 3: 20 min walking 5 km/h (1.667 km): MET 3.381; strength 40 min at 5.0
    const r = sessionBurn(
      session({
        cardioSets: [{ durationS: 1200, distanceM: 1666.67 }],
        strengthSets: [{ weightKg: null, reps: 10 }],
      }),
    );
    const cardio = (11.8333 / 3.5 - 1) * 70 * (1 / 3);
    const strength = 4 * 70 * (40 / 60);
    expect(r.kcal).toBe(Math.round((cardio + strength) / 10) * 10);
  });
  it('a cardio-only session has no strength burn', () => {
    const r = sessionBurn(session({ cardioSets: [{ durationS: 1800 }], feel: 4 }));
    expect(r.kcal).toBe(Math.round((7 * 70 * 0.5) / 10) * 10); // 245 -> 250
  });
  it('net burn is never negative (cardio MET never below the 2 floor, strength never below 3.5)', () => {
    expect(sessionBurn(session({ feel: 1, finishedAt: at(10) })).kcal).toBeGreaterThan(0);
    expect(sessionBurn(session({ cardioSets: [{ durationS: 600, distanceM: 10 }], feel: 1 })).kcal).toBeGreaterThanOrEqual(0);
  });
  it('caps one session at 1,200 kcal and flags it', () => {
    const r = sessionBurn(
      session({
        weightKg: 350,
        finishedAt: at(150),
        cardioSets: [{ durationS: 9000, distanceM: 30000 }],
        feel: 5,
      }),
    );
    expect(r.kcal).toBe(SESSION_KCAL_CAP);
    expect(r.capped).toBe(true);
    expect(r.flags).toContain('capped');
  });
  it('is not capped below the limit', () => {
    expect(sessionBurn(session()).capped).toBe(false);
  });
});

describe('dayBurn', () => {
  it('sums, ignores null, rounds to 10', () => {
    expect(dayBurn([300, null, 250])).toEqual({ kcal: 550, capped: false });
    expect(dayBurn([])).toEqual({ kcal: 0, capped: false });
  });
  it('caps at 2,000', () => {
    expect(dayBurn([1200, 1200])).toEqual({ kcal: DAY_KCAL_CAP, capped: true });
  });
});

describe('bmrForDay', () => {
  const calc = { heightCm: 175, age: 30, sex: 'male' as const };
  const scan = (o: Partial<ScanForEnergy> = {}): ScanForEnergy => ({
    date: '2026-12-01',
    weightKg: 80,
    bodyFatPct: 20,
    leanMassKg: 64,
    bmrKcal: 1750,
    ...o,
  });
  const run = (o: Partial<Parameters<typeof bmrForDay>[0]>) =>
    bmrForDay({
      date: '2026-12-14',
      scan: scan(),
      currentWeightKg: 80,
      calc,
      ...o,
    });

  it('uses the printed InBody BMR from a fresh scan', () => {
    expect(run({})).toEqual({
      kcal: 1750,
      source: 'inbody',
      scanDate: '2026-12-01',
      staleReasons: [],
    });
  });
  it('fresh scan without a printed BMR uses Katch-McArdle from lean mass, else from weight x body fat', () => {
    expect(run({ scan: scan({ bmrKcal: null }) })).toMatchObject({
      kcal: Math.round(katchMcArdle(64)),
      source: 'katch_mcardle',
    });
    expect(run({ scan: scan({ bmrKcal: null, leanMassKg: null }) }).kcal).toBe(Math.round(katchMcArdle(64)));
  });
  it('fresh scan with nothing usable falls to Mifflin', () => {
    const r = run({
      scan: scan({ bmrKcal: null, leanMassKg: null, bodyFatPct: null }),
    });
    expect(r.source).toBe('mifflin_st_jeor');
    expect(r.kcal).toBe(Math.round(mifflinStJeor({ weightKg: 80, ...calc })));
  });
  it('no scan: Mifflin with the current weight, reason no_scan', () => {
    const r = run({ scan: null, currentWeightKg: 75 });
    expect(r).toEqual({
      kcal: Math.round(mifflinStJeor({ weightKg: 75, ...calc })),
      source: 'mifflin_st_jeor',
      scanDate: null,
      staleReasons: ['no_scan'],
    });
  });
  it('exactly 8 weeks old is still fresh, one day more is stale', () => {
    expect(run({ date: '2027-01-26', scan: scan() }).source).toBe('inbody'); // 56 days
    const r = run({ date: '2027-01-27', scan: scan() }); // 57 days
    expect(r.source).toBe('mifflin_st_jeor');
    expect(r.staleReasons).toEqual(['older_than_weeks']);
  });
  it('exactly 2 kg off is fresh, over 2 kg is stale (either direction)', () => {
    expect(run({ currentWeightKg: 78 }).source).toBe('inbody');
    expect(run({ currentWeightKg: 82 }).source).toBe('inbody');
    expect(run({ currentWeightKg: 77.9 })).toMatchObject({
      source: 'mifflin_st_jeor',
      staleReasons: ['weight_changed'],
    });
    expect(run({ currentWeightKg: 82.1 }).staleReasons).toEqual(['weight_changed']);
  });
  it('both stale reasons are listed; Mifflin uses the current weight', () => {
    const r = run({ date: '2027-03-01', currentWeightKg: 70 });
    expect(r.staleReasons).toEqual(['older_than_weeks', 'weight_changed']);
    expect(r.kcal).toBe(Math.round(mifflinStJeor({ weightKg: 70, ...calc })));
  });
  it('custom rules apply', () => {
    expect(run({ currentWeightKg: 79, rules: { staleWeeks: 8, staleKg: 0.5 } }).source).toBe('mifflin_st_jeor');
  });
  it('a stale scan with no calculation or weight gives no number, but keeps the reasons', () => {
    expect(run({ date: '2027-03-01', calc: null })).toEqual({
      kcal: null,
      source: null,
      scanDate: '2026-12-01',
      staleReasons: ['older_than_weeks'],
    });
    expect(run({ scan: null, currentWeightKg: null, calc })).toMatchObject({
      kcal: null,
      source: null,
    });
  });
  it('a stale scan with no current weigh-in falls back to the scan weight', () => {
    expect(run({ date: '2027-03-01', currentWeightKg: null }).kcal).toBe(Math.round(mifflinStJeor({ weightKg: 80, ...calc })));
  });
  it('a scan without weight cannot trip the weight rule', () => {
    expect(run({ scan: scan({ weightKg: null }), currentWeightKg: 60 }).source).toBe('inbody');
  });
});

describe('expenditure', () => {
  it('daily = BMR x factor + burn, default 1.2', () => {
    expect(dayExpenditure({ bmrKcal: 1700, burnKcal: 300 })).toEqual({
      base: 2040,
      burn: 300,
      total: 2340,
    });
  });
  it('clamps the factor to 1.1..1.6 and never lets burn go negative', () => {
    expect(dayExpenditure({ bmrKcal: 1000, baseFactor: 3, burnKcal: -5 })).toEqual({ base: 1600, burn: 0, total: 1600 });
    expect(dayExpenditure({ bmrKcal: 1000, baseFactor: 0.5, burnKcal: 0 }).base).toBe(1100);
  });
  it('a week sums seven days, burn on its own days', () => {
    const w = weekEnergy({
      date: '2026-12-16',
      today: '2026-12-20',
      bmrKcal: 1700,
      burnByDate: { '2026-12-14': 300, '2026-12-16': 400, '2026-12-19': 250 },
    });
    expect(w.days.map((d) => d.date)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    expect(w.baseKcal).toBe(2040 * 7);
    expect(w.burnKcal).toBe(950);
    expect(w.totalKcal).toBe(2040 * 7 + 950);
    expect(w.soFar).toBe(false);
  });
  it('future days carry no burn and mark the week "so far"', () => {
    const w = weekEnergy({
      date: '2026-12-14',
      today: '2026-12-15',
      bmrKcal: 1700,
      burnByDate: { '2026-12-14': 300, '2026-12-17': 999 },
    });
    expect(w.burnKcal).toBe(300);
    expect(w.soFar).toBe(true);
    expect(w.days[3]).toMatchObject({ future: true, burn: 0, total: 2040 });
  });
});

describe('plannedVsDone', () => {
  const base = { date: '2026-12-16', today: '2026-12-18' };
  it('splits planned, done, missed (past only) and extra, inside the week only', () => {
    const r = plannedVsDone({
      ...base,
      scheduledOn: ['2026-12-14', '2026-12-16', '2026-12-17', '2026-12-19', '2026-12-28'],
      doneOn: ['2026-12-14', '2026-12-15', '2026-12-15', '2026-12-17', '2026-12-13'],
    });
    expect(r.planned).toEqual(['2026-12-14', '2026-12-16', '2026-12-17', '2026-12-19']);
    expect(r.doneDays).toEqual(['2026-12-14', '2026-12-15', '2026-12-17']);
    expect(r.plannedDone).toEqual(['2026-12-14', '2026-12-17']);
    expect(r.missed).toEqual(['2026-12-16']);
    expect(r.extra).toEqual(['2026-12-15']);
  });
  it('empty week', () => {
    expect(plannedVsDone({ ...base, scheduledOn: [], doneOn: [] })).toEqual({
      planned: [],
      doneDays: [],
      plannedDone: [],
      missed: [],
      extra: [],
    });
  });
});

describe('extra workout day', () => {
  const zigzag: WeekPlan = {
    pattern: 'zigzag',
    highDays: [1, 3, 5],
    extra: { protein: 0, carbs: 50, fat: 0 },
  };
  const trainRest: WeekPlan = {
    pattern: 'training_rest',
    train: { protein: 0, carbs: 50, fat: 0 },
    rest: { protein: 0, carbs: -50, fat: 0 },
  };
  const linear: WeekPlan = { pattern: 'linear' };
  const tz = 'Europe/London';
  // 2026-12-17 is a Thursday (lower day under high days Mon/Wed/Fri)
  const thu = (o: Partial<ExtraDayLog> = {}): ExtraDayLog => ({
    status: 'completed',
    startedAt: '2026-12-17T10:00:00Z',
    workoutId: null,
    workoutScheduledOn: null,
    ...o,
  });
  const check = (log: ExtraDayLog, plan: WeekPlan | null, scheduledOn: string[] = [], zone = tz) =>
    isExtraWorkoutDay({ log, timeZone: zone, scheduledOn, plan });

  it('zigzag lower day, nothing scheduled: extra', () => {
    expect(check(thu(), zigzag)).toBe(true);
  });
  it('zigzag high day: not extra, even with nothing scheduled', () => {
    expect(check(thu({ startedAt: '2026-12-16T10:00:00Z' }), zigzag)).toBe(false);
  });
  it('a workout scheduled that day makes it planned', () => {
    expect(check(thu(), zigzag, ['2026-12-17'])).toBe(false);
    expect(check(thu(), trainRest, ['2026-12-17'])).toBe(false);
  });
  it('training/rest: any unscheduled day is extra', () => {
    expect(check(thu(), trainRest, ['2026-12-15'])).toBe(true);
  });
  it('a swap that moved the planned workout to today counts as planned', () => {
    expect(check(thu({ workoutId: 'w1', workoutScheduledOn: '2026-12-17' }), zigzag)).toBe(false);
  });
  it('a planned workout done on another day than it is scheduled is extra there', () => {
    expect(check(thu({ workoutId: 'w1', workoutScheduledOn: '2026-12-19' }), zigzag)).toBe(true);
  });
  it('linear plan or no plan: no notice', () => {
    expect(check(thu(), linear)).toBe(false);
    expect(check(thu(), null)).toBe(false);
  });
  it('a discarded or in-progress log never counts', () => {
    expect(check(thu({ status: 'discarded' }), zigzag)).toBe(false);
    expect(check(thu({ status: 'in_progress' }), zigzag)).toBe(false);
  });
  it('uses the client time zone: 23:30 UTC Wed is already Thursday in Sydney, still Wednesday (high day) in London', () => {
    const log = thu({ startedAt: '2026-12-16T23:30:00Z' });
    expect(check(log, zigzag, [], 'Europe/London')).toBe(false);
    expect(check(log, zigzag, [], 'Australia/Sydney')).toBe(true);
  });
  it('just after local midnight belongs to the new day', () => {
    // 00:05 Thursday London (GMT in December) = 2026-12-17T00:05Z
    expect(check(thu({ startedAt: '2026-12-17T00:05:00Z' }), zigzag)).toBe(true);
    expect(check(thu({ startedAt: '2026-12-16T23:55:00Z' }), zigzag)).toBe(false);
  });
  it('two logs on one day give one extra day', () => {
    const logs = [
      thu(),
      thu({ startedAt: '2026-12-17T17:00:00Z' }),
      thu({ startedAt: '2026-12-16T10:00:00Z' }),
      thu({ status: 'discarded', startedAt: '2026-12-18T10:00:00Z' }),
    ];
    expect(extraWorkoutDays({ logs, timeZone: tz, scheduledOn: [], plan: zigzag })).toEqual(['2026-12-17']);
  });
});
