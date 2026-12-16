import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/dates/dates';
import { dayTargets } from '../../src/food/week-plan';
import {
  adherenceDays,
  comparableSessions,
  feelWentUp,
  harderAtSameLoad,
  intakeVsTarget,
  loggingGap,
  lowerOutputLowerIntake,
  missedWeekday,
  proteinUnderTarget,
  sleepShift,
  trainingRestSuggestion,
  weeklyBaseline,
  weightTrend,
  type DayAgainst,
  type ScheduledDay,
  type Session,
} from '../../src/insights/rules';

const goal = { calories: 2000, protein: 150, carbs: 200, fat: 60 };
const MON = '2026-03-02'; // a Monday

describe('missedWeekday (I1-1)', () => {
  // Mon/Wed/Fri for 5 weeks; Wednesdays all missed except one
  const make = (wedDone: boolean[], othersDone = true): ScheduledDay[] =>
    wedDone.flatMap((done, w) => [
      { date: addDays(MON, w * 7), done: othersDone },
      { date: addDays(MON, w * 7 + 2), done },
      { date: addDays(MON, w * 7 + 4), done: othersDone },
    ]);
  it('4 of the last 5 same-weekday workouts missed, other days done: triggers with the dates', () => {
    const r = missedWeekday(make([false, false, true, false, false]));
    expect(r).toMatchObject({ triggered: true, sufficiency: 'enough', weekday: 3, missed: 4, otherDaysRate: 1 });
    expect(r.dates).toHaveLength(5);
    expect(r.dates[0]).toBe('2026-03-04');
  });
  it('3 of 5 does not trigger; 3-of-4 option does', () => {
    expect(missedWeekday(make([false, false, true, true, false])).triggered).toBe(false);
    expect(missedWeekday(make([false, true, false, false]), { misses: 3, window: 4 }).triggered).toBe(true);
  });
  it('does not trigger when the other days are also mostly missed', () => {
    const days = make([false, false, false, false, false], false);
    expect(missedWeekday(days).triggered).toBe(false);
  });
  it('fewer than 5 scheduled on any weekday = not enough data', () => {
    const r = missedWeekday(make([false, false, false, false]));
    expect(r).toMatchObject({ triggered: false, sufficiency: 'not_enough' });
    expect(missedWeekday([])).toMatchObject({ triggered: false, sufficiency: 'not_enough' });
  });
  it('only scheduled days count: unscheduled weekdays are not misses', () => {
    // Wednesday scheduled only 5 times, all done; nothing else scheduled on other weekdays
    const days = [0, 1, 2, 3, 4].map((w) => ({ date: addDays(MON, w * 7 + 2), done: true }));
    expect(missedWeekday(days).triggered).toBe(false);
  });
});

describe('comparable sessions and feel (I1-2)', () => {
  const s = (date: string, volumeKg: number, feel: number | null, deload = false): Session => ({ date, volumeKg, feel, deload });
  it('comparable = within 5%, no deload', () => {
    expect(comparableSessions(s('a', 1000, 3), s('b', 1049, 3))).toBe(true);
    expect(comparableSessions(s('a', 1000, 3), s('b', 1051, 3))).toBe(false);
    expect(comparableSessions(s('a', 1000, 3), s('b', 1000, 3, true))).toBe(false);
    expect(comparableSessions(s('a', 0, 3), s('b', 0, 3))).toBe(false);
  });
  const calm = [s('2026-01-01', 1000, 2), s('2026-01-08', 1000, 2), s('2026-01-15', 1000, 2), s('2026-01-22', 1000, 3)];
  it('two comparable sessions 2+ steps above the median trigger', () => {
    const r = harderAtSameLoad([...calm, s('2026-01-29', 1010, 4), s('2026-02-05', 1020, 5)]);
    expect(r.triggered).toBe(true);
    expect(r.sessions.map((x) => x.date)).toEqual(['2026-01-29', '2026-02-05']);
    expect(r.medianFeel).toBe(2);
  });
  it('input order does not matter', () => {
    expect(harderAtSameLoad([s('2026-02-05', 1020, 5), ...calm, s('2026-01-29', 1010, 4)].reverse()).triggered).toBe(true);
  });
  it('does not trigger when volume changed, a deload sits between, or only one felt hard', () => {
    expect(harderAtSameLoad([...calm, s('2026-01-29', 1010, 4), s('2026-02-05', 1200, 5)]).triggered).toBe(false);
    expect(harderAtSameLoad([...calm, s('2026-01-29', 1010, 4), s('2026-02-05', 1020, 5, true)]).triggered).toBe(false);
    expect(harderAtSameLoad([...calm, s('2026-01-29', 1010, 2), s('2026-02-05', 1020, 5)]).triggered).toBe(false);
  });
  it('unanswered feel in the last runs does not trigger; too few answers is not enough data', () => {
    expect(harderAtSameLoad([...calm, s('2026-01-29', 1010, null), s('2026-02-05', 1020, 5)]).triggered).toBe(false);
    expect(harderAtSameLoad([s('a', 1, 1), s('b', 1, 5), s('c', 1, 5)])).toMatchObject({ triggered: false, sufficiency: 'not_enough' });
  });
});

describe('weekly baseline (I1-3)', () => {
  const w = (i: number, volumeKg: number, sessions: number) => ({ weekStart: addDays(MON, i * 7), volumeKg, sessions });
  const prev = [w(0, 10000, 4), w(1, 10000, 4), w(2, 10000, 4), w(3, 10000, 4)];
  it('at or under 80% of the 4-week baseline is below', () => {
    expect(weeklyBaseline(w(4, 8000, 4), prev)).toMatchObject({ below: true, sufficiency: 'enough', baselineVolumeKg: 10000 });
    expect(weeklyBaseline(w(4, 8100, 4), prev).below).toBe(false);
    expect(weeklyBaseline(w(4, 10000, 3), prev).below).toBe(true); // sessions 75%
  });
  it('3 weeks = limited, fewer = not enough, empty weeks are not a baseline', () => {
    expect(weeklyBaseline(w(3, 1, 1), prev.slice(0, 3)).sufficiency).toBe('limited');
    expect(weeklyBaseline(w(2, 1, 1), prev.slice(0, 2))).toMatchObject({ below: false, sufficiency: 'not_enough' });
    expect(weeklyBaseline(w(4, 1, 0), [w(0, 0, 0), w(1, 0, 0), w(2, 0, 0), w(3, 0, 0)]).sufficiency).toBe('not_enough');
  });
});

describe('adherence against N3 day targets', () => {
  const days = (n: number, kcal: (i: number) => number | null, protein: (i: number) => number | null) =>
    Array.from({ length: n }, (_, i) => ({ date: addDays(MON, i), kcal: kcal(i), proteinG: protein(i) }));

  it('uses the N3 target of each day (reuses dayTargets)', () => {
    const plan = { pattern: 'training_rest' as const, train: { protein: 0, carbs: 50, fat: 0 }, rest: { protein: 0, carbs: -50, fat: 0 } };
    const rows = adherenceDays(goal, plan, days(2, () => 1000, () => 100), new Set([MON]));
    const t = dayTargets(goal, plan, MON, true);
    expect(rows[0]).toMatchObject({ date: MON, kind: t.kind, targetKcal: t.calories, targetProteinG: t.protein });
    expect(rows[1]?.kind).not.toBe(rows[0]?.kind);
  });

  const against = (kcals: (number | null)[], proteins: (number | null)[], target = 2000, tp = 150): DayAgainst[] =>
    kcals.map((k, i) => ({ date: addDays(MON, i), kind: 'standard', targetKcal: target, targetProteinG: tp, kcal: k, proteinG: proteins[i] ?? null }));

  it('intake: average under 85% on 4+ logged days; not logged is never 0', () => {
    expect(intakeVsTarget(against([1600, 1600, 1600, 1600], [])).low).toBe(true);
    expect(intakeVsTarget(against([1700, 1700, 1700, 1700], [])).low).toBe(false); // exactly 85% is not under
    expect(intakeVsTarget(against([1000, 1000, 1000, null, null, null, null], []))).toMatchObject({ low: false, sufficiency: 'not_enough', loggedDays: 3 });
  });

  it('protein: under 80% on 4 of the last 7 logged days', () => {
    const under = 100; // < 120
    expect(proteinUnderTarget(against(Array<number>(7).fill(2000), [under, under, under, under, 150, 150, 150])).triggered).toBe(true);
    expect(proteinUnderTarget(against(Array<number>(7).fill(2000), [under, under, under, 150, 150, 150, 150])).triggered).toBe(false);
    expect(proteinUnderTarget(against(Array<number>(7).fill(2000), [120, 120, 120, 120, 120, 120, 120])).triggered).toBe(false); // exactly 80%
  });
  it('protein: fewer than 4 logged days is not enough; an old run of low days outside the last 7 does not count', () => {
    expect(proteinUnderTarget(against([2000, 2000, 2000], [50, 50, 50]))).toMatchObject({ triggered: false, sufficiency: 'not_enough' });
    const p = [50, 50, 50, 50, 150, 150, 150, 150, 150, 150, 150];
    expect(proteinUnderTarget(against(Array<number>(11).fill(2000), p)).triggered).toBe(false);
  });

  it('combined (I1-3) needs both, and either missing data means not enough', () => {
    const below = weeklyBaseline({ weekStart: MON, volumeKg: 1, sessions: 1 }, Array.from({ length: 4 }, (_, i) => ({ weekStart: MON, volumeKg: 10, sessions: 4 + i * 0 })));
    const low = intakeVsTarget(against([1500, 1500, 1500, 1500], []));
    const fine = intakeVsTarget(against([2000, 2000, 2000, 2000], []));
    expect(lowerOutputLowerIntake(below, low)).toEqual({ triggered: true, sufficiency: 'enough' });
    expect(lowerOutputLowerIntake(below, fine).triggered).toBe(false);
    expect(lowerOutputLowerIntake(below, intakeVsTarget([]))).toEqual({ triggered: false, sufficiency: 'not_enough' });
  });
});

describe('loggingGap (I1-5)', () => {
  const today = '2026-03-29';
  const first = '2026-02-01';
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => addDays(today, -(from + i)));
  it('<= 2 of last 7 after >= 5 of 7 in each of the 3 weeks before triggers', () => {
    const logged = [...run(0, 1), ...run(7, 11), ...run(14, 18), ...run(21, 25)];
    expect(loggingGap(logged, today, first)).toMatchObject({ triggered: true, lastWeekDays: 2, earlierWeekDays: [5, 5, 5] });
  });
  it('3 days last week, or a thin earlier week, does not trigger', () => {
    expect(loggingGap([...run(0, 2), ...run(7, 27)], today, first).triggered).toBe(false);
    expect(loggingGap([...run(0, 1), ...run(7, 11), ...run(14, 17), ...run(21, 25)], today, first).triggered).toBe(false);
  });
  it('under 4 weeks of history is not enough data', () => {
    expect(loggingGap(run(7, 27), today, '2026-03-10')).toMatchObject({ triggered: false, sufficiency: 'not_enough' });
  });
});

describe('weightTrend (I1-6)', () => {
  const today = '2026-03-22';
  const loggedAll = Array.from({ length: 21 }, (_, i) => addDays(today, -i));
  // one weigh-in every 3 days for 21 days, linear drift per day
  const series = (perDay: number) => Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, -20 + i * 3), kg: 80 + perDay * (i * 3) }));
  const lose = { direction: 'lose' as const, plannedKgPerWeek: 0.5 };
  it('flat weight against a loss goal triggers', () => {
    expect(weightTrend(series(0), loggedAll, today, lose)).toMatchObject({ triggered: true, sufficiency: 'enough' });
  });
  it('on-track loss does not trigger and reports the rate', () => {
    const r = weightTrend(series(-0.5 / 7), loggedAll, today, lose);
    expect(r.triggered).toBe(false);
    expect(r.actualKgPerWeek).toBeGreaterThan(0.3);
  });
  it('gain goal: moving up is on track, losing triggers', () => {
    const gain = { direction: 'gain' as const, plannedKgPerWeek: 0.25 };
    expect(weightTrend(series(0.25 / 7), loggedAll, today, gain).triggered).toBe(false);
    expect(weightTrend(series(-0.25 / 7), loggedAll, today, gain).triggered).toBe(true);
  });
  it('thin data is "not enough", never a trigger', () => {
    expect(weightTrend(series(0).slice(0, 5), loggedAll, today, lose)).toMatchObject({ triggered: false, sufficiency: 'not_enough', actualKgPerWeek: null });
    expect(weightTrend(series(0), loggedAll.slice(0, 10), today, lose).sufficiency).toBe('not_enough'); // <70% logged
    expect(weightTrend(series(0), loggedAll, today, { direction: 'lose', plannedKgPerWeek: 0 }).sufficiency).toBe('not_enough');
  });
});

describe('sleepShift (I1-7)', () => {
  const today = '2026-03-29';
  const nights = (recent: number, base: number, recentN = 7, baseN = 28) => [
    ...Array.from({ length: recentN }, (_, i) => ({ date: addDays(today, -i), hours: recent })),
    ...Array.from({ length: baseN }, (_, i) => ({ date: addDays(today, -(7 + i)), hours: base })),
  ];
  it('1 h below own baseline plus harder sessions triggers', () => {
    expect(sleepShift(nights(6, 7.2), today, true)).toMatchObject({ triggered: true, sufficiency: 'enough', recentAvg: 6 });
  });
  it('needs the harder-feel signal and a full hour', () => {
    expect(sleepShift(nights(6, 7.2), today, false).triggered).toBe(false);
    expect(sleepShift(nights(6.5, 7.2), today, true).triggered).toBe(false);
  });
  it('too few nights is not enough data', () => {
    expect(sleepShift(nights(6, 7.2, 4), today, true)).toMatchObject({ triggered: false, sufficiency: 'not_enough' });
    expect(sleepShift(nights(6, 7.2, 7, 10), today, true).sufficiency).toBe('not_enough');
  });
  it('feelWentUp compares averages', () => {
    expect(feelWentUp([4, 4], [3, 3])).toBe(true);
    expect(feelWentUp([3, 3], [3, 3])).toBe(false);
    expect(feelWentUp([], [3])).toBe(false);
  });
});

describe('trainingRestSuggestion (owner 15 Dec: a hard workout never changes the day target)', () => {
  it('suggests to the coach for a Linear client with 3+ hard sessions two weeks running', () => {
    expect(trainingRestSuggestion('linear', [1, 3, 4])).toEqual({ suggest: true, changesDayTarget: false });
  });
  it('not for other patterns, one hard week, or too little history', () => {
    expect(trainingRestSuggestion('training_rest', [3, 3]).suggest).toBe(false);
    expect(trainingRestSuggestion('zigzag', [3, 3]).suggest).toBe(false);
    expect(trainingRestSuggestion('linear', [2, 3]).suggest).toBe(false);
    expect(trainingRestSuggestion('linear', [4]).suggest).toBe(false);
  });
  it('never changes a day target, whatever the load', () => {
    const before = dayTargets(goal, { pattern: 'linear' }, MON, true);
    const s = trainingRestSuggestion('linear', [7, 7]);
    expect(s.suggest).toBe(true);
    expect(s.changesDayTarget).toBe(false);
    expect(dayTargets(goal, { pattern: 'linear' }, MON, true)).toEqual(before);
  });
});
