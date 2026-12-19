import { describe, expect, it } from 'vitest';
import {
  BASE_FACTOR_MIN,
  DAY_BURN_CAP_KCAL,
  DEFAULT_BASE_FACTOR,
  SESSION_BURN_CAP_KCAL,
  bmrForDay,
  cardioMet,
  dayBurn,
  dayExpenditure,
  groupBurnByDay,
  plannedVsDone,
  sessionBurn,
  sessionMinutes,
  strengthMet,
  weekEnergy,
  type EnergyLog,
} from '../../src/nutrition/energy';

const log = (over: Partial<EnergyLog> = {}): EnergyLog => ({
  startedAt: '2026-12-07T09:00:00Z',
  finishedAt: '2026-12-07T09:45:00Z',
  autoFinished: false,
  feel: 3,
  sets: [],
  ...over,
});
const at = (min: number) => new Date(Date.parse('2026-12-07T09:00:00Z') + min * 60000).toISOString();

describe('strengthMet (Compendium rows)', () => {
  it.each([
    [1, 3.5],
    [2, 4.5],
    [3, 5.0],
    [4, 5.5],
    [5, 6.0],
  ])('feel %i -> %f', (feel, met) => expect(strengthMet(feel).met).toBe(met));
  it('flags a missing or invalid effort and scores Good', () => {
    expect(strengthMet(null)).toEqual({ met: 5.0, flags: ['effort_not_given'] });
    expect(strengthMet(9).flags).toEqual(['effort_not_given']);
  });
});

describe('cardioMet (ACSM)', () => {
  it('walking equation up to 6 km/h', () => {
    const r = cardioMet({ durationSec: 3600, distanceM: 5000 }, 3);
    expect(r.met).toBeCloseTo((0.1 * (5000 / 60) + 3.5) / 3.5, 6);
  });
  it('exactly 6 km/h is still walking; just above is running', () => {
    const walk = cardioMet({ durationSec: 3600, distanceM: 6000 }, 3).met;
    const run = cardioMet({ durationSec: 3600, distanceM: 6001 }, 3).met;
    expect(walk).toBeCloseTo((0.1 * 100 + 3.5) / 3.5, 6);
    expect(run).toBeCloseTo((0.2 * (6001 / 60) + 3.5) / 3.5, 6);
  });
  it('running 9 km/h level (example 4): MET 9.571', () => {
    expect(cardioMet({ durationSec: 600, distanceM: 1500 }, 4).met).toBeCloseTo(9.5714, 3);
  });
  it('grade adds to walking (1.8 v g) and running (0.9 v g)', () => {
    const w = cardioMet({ durationSec: 3600, distanceM: 5000, inclinePct: 5 }, 3).met;
    expect(w).toBeCloseTo((0.1 * (5000 / 60) + 1.8 * (5000 / 60) * 0.05 + 3.5) / 3.5, 6);
    const r = cardioMet({ durationSec: 3600, distanceM: 9000, inclinePct: 5 }, 3).met;
    expect(r).toBeCloseTo((0.2 * 150 + 0.9 * 150 * 0.05 + 3.5) / 3.5, 6);
  });
  it('clamps to 2..12', () => {
    expect(cardioMet({ durationSec: 3600, distanceM: 500 }, 3).met).toBe(2);
    expect(cardioMet({ durationSec: 3600, distanceM: 30000 }, 3).met).toBe(12);
  });
  it('time only: effort table, Good when not given', () => {
    expect([1, 2, 3, 4, 5].map((f) => cardioMet({ durationSec: 600 }, f).met)).toEqual([4, 5, 6, 8, 10]);
    expect(cardioMet({ durationSec: 600 }, null)).toEqual({ met: 6, flags: ['effort_not_given'] });
  });
});

describe('sessionMinutes', () => {
  it('finish minus start', () => expect(sessionMinutes(log())).toEqual({ minutes: 45, flags: [] }));
  it('clamps to 10..150', () => {
    expect(sessionMinutes(log({ finishedAt: at(3) })).minutes).toBe(10);
    expect(sessionMinutes(log({ finishedAt: at(400) })).minutes).toBe(150);
  });
  it('auto-finished: first to last set + 5 min, flagged', () => {
    const l = log({
      autoFinished: true,
      finishedAt: at(600),
      sets: [
        { kind: 'strength', completedAt: at(2) },
        { kind: 'strength', completedAt: at(32) },
      ],
    });
    expect(sessionMinutes(l)).toEqual({ minutes: 35, flags: ['time_estimated'] });
  });
  it('auto-finished with no usable sets falls back to the clamp, flagged', () => {
    const l = log({ autoFinished: true, finishedAt: at(600) });
    expect(sessionMinutes(l)).toEqual({ minutes: 150, flags: ['time_estimated'] });
  });
  it('no finish time: 10 minutes minimum, flagged', () => {
    expect(sessionMinutes(log({ finishedAt: null })).flags).toEqual(['time_estimated']);
  });
});

describe('sessionBurn: examples 1-6 without a volume term', () => {
  const mins = (m: number) => ({ finishedAt: at(m) });
  it('ex1: 70 kg 45 min Good = 210', () => expect(sessionBurn(log(), 70).kcal).toBe(210));
  it('ex2: 90 kg 60 min Max = 450', () => expect(sessionBurn(log({ ...mins(60), feel: 5 }), 90).kcal).toBe(450));
  it('ex3: 55 kg 30 min Easy = 70', () => expect(sessionBurn(log({ ...mins(30), feel: 1 }), 55).kcal).toBe(70));
  it('ex4: 65 kg 50 min Hard, 10 min jog 1.5 km = 195 + 93 -> 290', () => {
    const l = log({ ...mins(50), feel: 4, sets: [{ kind: 'cardio', completedAt: at(50), durationSec: 600, distanceM: 1500 }] });
    expect(sessionBurn(l, 65).kcal).toBe(290);
  });
  it('ex5: 80 kg 40 min, effort not given = 210, flagged', () => {
    const r = sessionBurn(log({ ...mins(40), feel: null }), 80);
    expect(r.kcal).toBe(210);
    expect(r.flags).toContain('effort_not_given');
  });
  it('ex6: 60 kg 35 min run 5 km = 290', () => {
    const l = log({ ...mins(35), sets: [{ kind: 'cardio', completedAt: at(35), durationSec: 2100, distanceM: 5000 }] });
    expect(sessionBurn(l, 60).kcal).toBe(290);
  });
  it('caps one session at 1,200 and says so', () => {
    const r = sessionBurn(log({ finishedAt: at(150), feel: 5 }), 350);
    expect(r).toMatchObject({ kcal: SESSION_BURN_CAP_KCAL, capped: true });
  });
  it('never negative; cardio longer than the session leaves no strength time', () => {
    const l = log({ finishedAt: at(10), sets: [{ kind: 'cardio', completedAt: at(10), durationSec: 3600 }] });
    expect(sessionBurn(l, 70).kcal).toBeGreaterThanOrEqual(0);
    expect(sessionBurn(log(), 0).kcal).toBe(0);
  });
});

describe('dayBurn and grouping', () => {
  it('sums, rounds to 10 and caps at 2,000', () => {
    expect(dayBurn([210, 290])).toEqual({ kcal: 500, capped: false });
    expect(dayBurn([1200, 1200])).toEqual({ kcal: DAY_BURN_CAP_KCAL, capped: true });
  });
  it('groups finished logs by the client-local day (near midnight)', () => {
    const late = log({ startedAt: '2026-12-07T10:45:00Z', finishedAt: '2026-12-07T11:30:00Z' }); // 00:30 on the 8th in Auckland
    expect([...groupBurnByDay([late], 70, 'Pacific/Auckland').keys()]).toEqual(['2026-12-08']);
    expect([...groupBurnByDay([late], 70, 'UTC').keys()]).toEqual(['2026-12-07']);
  });
});

describe('bmrForDay', () => {
  const day = '2026-12-14';
  const profile = { heightCm: 170, age: 30, sex: 'female' as const, bodyFatPct: null, leanMassKg: null };
  const scan = { date: '2026-12-01', bmrKcal: 1580, weightKg: 70 };
  it('uses a recent scan', () => {
    const r = bmrForDay([scan], [{ date: '2026-12-10', weightKg: 70.5 }], profile, day);
    expect(r).toMatchObject({ kcal: 1580, source: 'inbody', date: '2026-12-01', stale: [] });
  });
  it('scan exactly 8 weeks old is still fresh, one day more is old', () => {
    expect(bmrForDay([{ ...scan, date: '2026-10-19' }], [], profile, day).source).toBe('inbody');
    const r = bmrForDay([{ ...scan, date: '2026-10-18' }], [{ date: day, weightKg: 70 }], profile, day);
    expect(r.source).toBe('mifflin');
    expect(r.stale).toEqual(['scan_old']);
  });
  it('weight exactly 2 kg from the scan is fresh, beyond is stale', () => {
    expect(bmrForDay([scan], [{ date: day, weightKg: 72 }], profile, day).source).toBe('inbody');
    const r = bmrForDay([scan], [{ date: day, weightKg: 72.1 }], profile, day);
    expect(r.stale).toEqual(['scan_weight_moved']);
    expect(r.kcal).toBe(Math.round(10 * 72.1 + 6.25 * 170 - 5 * 30 - 161));
  });
  it('formula without a scan: Mifflin, or Katch-McArdle with body fat', () => {
    const w = [{ date: day, weightKg: 80 }];
    expect(bmrForDay([], w, { ...profile, sex: 'male' }, day)).toMatchObject({ source: 'mifflin', kcal: 1718, stale: [] });
    expect(bmrForDay([], w, { ...profile, bodyFatPct: 25 }, day)).toMatchObject({ source: 'katch', kcal: Math.round(370 + 21.6 * 60) });
  });
  it('ignores scans after the day and scans without a bmr', () => {
    const r = bmrForDay(
      [
        { date: '2026-12-20', bmrKcal: 1700, weightKg: 70 },
        { date: '2026-12-02', bmrKcal: null, weightKg: 70 },
      ],
      [{ date: day, weightKg: 70 }],
      profile,
      day,
    );
    expect(r.source).toBe('mifflin');
  });
  it('none when there is no weight or no profile', () => {
    expect(bmrForDay([], [], profile, day)).toMatchObject({ kcal: null, source: 'none' });
    expect(bmrForDay([], [{ date: day, weightKg: 70 }], null, day)).toMatchObject({ kcal: null, source: 'none' });
  });
});

describe('dayExpenditure and weekEnergy', () => {
  it('base = bmr x factor (clamped 1.10..1.60), total adds burn', () => {
    expect(dayExpenditure(1580, DEFAULT_BASE_FACTOR, 240)).toEqual({ base: 1896, burn: 240, total: 2136 });
    expect(dayExpenditure(1000, 0.5, 0).base).toBe(Math.round(1000 * BASE_FACTOR_MIN));
    expect(dayExpenditure(null, 1.2, 100)).toEqual({ base: null, burn: 100, total: null });
  });
  const date = (i: number) => `2026-12-${String(7 + i).padStart(2, '0')}`;
  const burns: Record<string, number> = { '2026-12-07': 240, '2026-12-09': 330, '2026-12-12': 300 };
  const days = Array.from({ length: 7 }, (_, i) => ({ date: date(i), bmr: 1580, burn: burns[date(i)] ?? 0 }));
  it('the worked example week: 14,142 over all seven days once the week is over', () => {
    expect(weekEnergy(days, 1.2, '2026-12-20')).toEqual({ base: 13272, burn: 870, total: 14142, soFar: false, days: 7, missingBmrDays: 0 });
  });
  it('"so far" counts only the days up to today: a future day adds neither base nor burn', () => {
    // Mon 7 to Wed 9: 3 x 1,896 base + 240 + 330 burn
    expect(weekEnergy(days, 1.2, '2026-12-09')).toEqual({ base: 5688, burn: 570, total: 6258, soFar: true, days: 3, missingBmrDays: 0 });
    // a week that has not started yet counts nothing
    expect(weekEnergy(days, 1.2, '2026-12-06')).toEqual({ base: 0, burn: 0, total: 0, soFar: true, days: 0, missingBmrDays: 0 });
  });
  it("on the week's last day (today Sunday) all seven days count, but it is still so far: the day is not over", () => {
    expect(weekEnergy(days, 1.2, '2026-12-13')).toEqual({ base: 13272, burn: 870, total: 14142, soFar: true, days: 7, missingBmrDays: 0 });
  });
  it('a missing resting energy on a future day is not counted as missing', () => {
    const gap = days.map((x) => (x.date > '2026-12-09' ? { ...x, bmr: null } : x));
    expect(weekEnergy(gap, 1.2, '2026-12-09').missingBmrDays).toBe(0);
    expect(weekEnergy(gap, 1.2, '2026-12-20').missingBmrDays).toBe(4);
  });
});

describe('plannedVsDone', () => {
  const weeks = [
    { weekStart: '2026-11-16', scheduled: ['2026-11-16', '2026-11-18'], completed: ['2026-11-16', '2026-11-18'] },
    { weekStart: '2026-11-23', scheduled: ['2026-11-23', '2026-11-25'], completed: ['2026-11-23'] },
    { weekStart: '2026-11-30', scheduled: ['2026-11-30'], completed: ['2026-11-30', '2026-12-01', '2026-12-01'] },
    { weekStart: '2026-12-07', scheduled: ['2026-12-07', '2026-12-09', '2026-12-11'], completed: ['2026-12-07'] },
  ];
  it('counts planned, done, extra and missed (past days only)', () => {
    const r = plannedVsDone(weeks, '2026-12-10');
    expect(r.weeks[3]).toMatchObject({ planned: 3, done: 1, extra: 0, missed: 1 });
    expect(r.weeks[2]).toMatchObject({ planned: 1, done: 2, extra: 1, missed: 0 });
    expect(r.weeks[1]).toMatchObject({ missed: 1 });
  });
  it('averages done over the last 4 weeks', () => {
    expect(plannedVsDone(weeks, '2026-12-10').avgDone4w).toBe((2 + 1 + 2 + 1) / 4);
    expect(plannedVsDone([], '2026-12-10').avgDone4w).toBe(0);
  });
});
