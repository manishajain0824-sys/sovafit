import { describe, expect, it, vi } from 'vitest';
import { clientStatsAt, mergeRecords, replayRecords } from '../src/awards/history';
import { loadStyleOf } from '../src/awards/load-style';
import { detectPrs, logBests } from '../src/awards/prs';
import { strengthSeriesAll } from '../src/awards/strength-series';
import { ageLabel } from '../src/coach-home/client-overview';
import { checkClients } from '../src/coach-home/daily-check';
import { targetGap } from '../src/food/food';
import { calculateMacros, type MacroCalcInput } from '../src/nutrition/macro-calculator';
import { weightRecords } from '../src/progress/recap';
import { sessionBestRows } from '../src/progress/session-best';
import { exerciseSessions } from '../src/progress/strength';
import { displayWeight, formatDistance, formatWeight, prefillWeightKg, toKg } from '../src/units/units';
import { EX_A, mkLog } from './awards/helpers';

const at = (finishedAt: string, w = 100, r = 5, startedAt = finishedAt) =>
  mkLog([{ sets: [{ w, r }] }], { startedAt, finishedAt, lastActivityAt: finishedAt });

describe('F2: a kg weight on the half-pound grid stays as typed', () => {
  it('shows and pre-fills 53.75 kg and 12.7 kg', () => {
    expect(displayWeight(53.75, 'kg')).toBe(53.8);
    expect(prefillWeightKg(53.75, 'kg')).toBe(53.75);
    expect(prefillWeightKg(12.7, 'kg')).toBe(12.7);
  });
  it('still rounds a weight entered in lb', () => {
    expect(displayWeight(toKg(45, 'lb'), 'kg')).toBe(20.5);
    expect(prefillWeightKg(toKg(35, 'lb'), 'kg')).toBe(16);
  });
});

describe('F3: unit rounding is not a record', () => {
  it('35 lb then 16 kg is neither a heaviest nor an estimated 1RM record', () => {
    const best = logBests(at('2026-11-02T10:00:00Z', 15.876, 10));
    expect(detectPrs(at('2026-11-03T10:00:00Z', 16, 10), best, new Set())).toEqual([]);
  });
  it('matches reps at weight across units', () => {
    const best = logBests(at('2026-11-02T10:00:00Z', 15.876, 10));
    const kinds = detectPrs(at('2026-11-03T10:00:00Z', 16, 11), best, new Set()).map((p) => p.kind);
    expect(kinds).toContain('reps_at_weight');
  });
  it('a real step up is still a record', () => {
    const best = logBests(at('2026-11-02T10:00:00Z', 100, 5));
    const kinds = detectPrs(at('2026-11-03T10:00:00Z', 101, 5), best, new Set()).map((p) => p.kind);
    expect(kinds).toContain('heaviest');
  });
});

describe('F4: a workout over Monday midnight counts for the week it started', () => {
  it('keeps the streak', () => {
    const logs = [
      at('2026-10-28T19:00:00Z'),
      // Sunday 23:40 to Monday 00:20 in Los Angeles.
      at('2026-11-09T08:20:00Z', 100, 5, '2026-11-09T07:40:00Z'),
      at('2026-11-11T19:00:00Z'),
    ];
    expect(clientStatsAt(logs, 'America/Los_Angeles', '2026-11-12T19:00:00Z', 0).streak).toBe(3);
  });
});

describe('F9: display slips', () => {
  it('words a sub-calorie gap as on target', () => {
    expect(targetGap('calories', 2000.4, 2000)).toBe('on target');
  });
  it('shows a dash for a value that is not a number', () => {
    expect(formatWeight(Number.NaN, 'kg')).toBe('—');
    expect(ageLabel('nonsense', new Date('2026-11-05T00:00:00Z'))).toBe('—');
  });
  it('rounds metres before choosing the unit', () => {
    expect(formatDistance(999.996, 'kg')).toBe('1 km');
  });
});

describe("F10: missed uses the client's today when given", () => {
  const run = (today?: string) =>
    checkClients({
      clients: [{ id: 'c1', firstName: 'Sam', lastName: 'Lee', joinedOn: '2026-09-01', lastFinishedOn: '2026-11-01', ...(today ? { today } : {}) }],
      workouts: [{ id: 'w1', clientId: 'c1', name: 'Workout', scheduledOn: '2026-11-02', logs: [] }],
      assignments: [],
      prs: [],
      today: '2026-11-03',
      timeZone: 'Australia/Sydney',
    })[0]!.reasons.map((r) => r.kind);

  it('does not call a workout missed while the client is still on that day', () => {
    expect(run('2026-11-02')).not.toContain('missed');
    expect(run()).toContain('missed');
  });
});

describe('F11: a later workout on the same day is not history', () => {
  const morning = at('2026-11-05T08:00:00Z', 90);
  const evening = at('2026-11-05T18:00:00Z', 80);
  const history = strengthSeriesAll([morning, evening], 'UTC');

  it('gives the morning log no record and no comparison', () => {
    expect(weightRecords(morning, history, 'UTC').size).toBe(0);
    expect(sessionBestRows(morning, history, 'kg', 'UTC')[0]).toMatchObject({ compare: compareNone(morning), heaviestYet: false });
  });
  // What the row says with no history at all.
  function compareNone(log: typeof morning) {
    return sessionBestRows(log, new Map(), 'kg', 'UTC')[0]!.compare;
  }
});

describe('F12: replay order follows instants, not text', () => {
  // As text "2026-12-01 10:00:00+00" sorts before "2026-12-01T09:00:00.5Z"; in time it is an hour after.
  const later = at('2026-12-01 10:00:00+00', 110);
  const earlier = at('2026-12-01T09:00:00.5Z', 100);

  it('replays awards in time order', () => {
    expect(replayRecords([later, earlier]).prs.get(later.id)?.length).toBeGreaterThan(0);
  });
  it('orders strength series and recent sessions in time order', () => {
    expect(strengthSeriesAll([later, earlier]).get(EX_A)!.map((p) => p.logId)).toEqual([earlier.id, later.id]);
    expect(exerciseSessions([earlier, later], EX_A, 'UTC', 5).map((s) => s.logId)).toEqual([later.id, earlier.id]);
  });
});

describe('F14: custom percents and lean mass are checked', () => {
  const base: MacroCalcInput = {
    weightKg: 60,
    bodyFatPct: null,
    heightCm: 165,
    age: 30,
    sex: 'female',
    activity: 'sedentary',
    direction: 'maintain',
    rateLbPerWeek: 0,
    preset: 'balanced',
  };
  it('gives nothing for a lean mass above body weight', () => {
    expect(calculateMacros({ ...base, leanMassKg: 200 })).toBeNull();
  });
  it('gives nothing for custom percents that do not add to 100', () => {
    expect(calculateMacros({ ...base, preset: 'custom', customPercents: { protein: 50, carbs: 50, fat: 50 } })).toBeNull();
    expect(calculateMacros({ ...base, preset: 'custom', customPercents: { protein: 30, carbs: 40, fat: 30 } })).not.toBeNull();
  });
});

describe('F15: a band on a pull-up or dip is help', () => {
  it('reads as assisted', () => {
    for (const name of ['Pull-up (band)', 'Banded Chin-Up', 'Band Dips', 'Muscle Up with Band']) expect(loadStyleOf(name), name).toBe('assisted');
  });
  it('leaves resisted and other band moves alone', () => {
    expect(loadStyleOf('Banded Push-Up')).toBe('added');
    expect(loadStyleOf('Band Pull Apart')).toBe('weight');
  });
});

describe('small steps are not hidden', () => {
  it('earns a record once the steps add up past the tolerance', () => {
    const logs = [100, 100.25, 100.5, 100.75].map((w, i) => at(`2026-11-0${i + 2}T10:00:00Z`, w));
    const { prs } = replayRecords(logs);
    expect(prs.get(logs[2]!.id)!.map((p) => p.kind)).toContain('heaviest');
    expect(mergeRecords(mergeRecords([], logs[0]!), logs[1]!).find((r) => r.kind === 'heaviest')!.valueKg).toBe(100);
    // "Heaviest yet" on the finish screen follows the same rule.
    expect(weightRecords(logs[2]!, strengthSeriesAll(logs), 'UTC').size).toBe(1);
    expect(weightRecords(logs[1]!, strengthSeriesAll(logs), 'UTC').size).toBe(0);
  });
});

describe('a workout over Monday midnight does not empty the week it finished in', () => {
  it('keeps the streak when it is the only workout of that week', () => {
    const logs = [
      at('2026-10-28T19:00:00Z'),
      // Sunday 1 Nov 23:40 to Monday 2 Nov 00:20 in Los Angeles: the only workout of the week of 2 Nov.
      at('2026-11-02T08:20:00Z', 100, 5, '2026-11-02T07:40:00Z'),
      at('2026-11-11T19:00:00Z'),
    ];
    expect(clientStatsAt(logs, 'America/Los_Angeles', '2026-11-12T19:00:00Z', 0).streak).toBe(3);
  });
});

describe('a weight entered in pounds that lands on the 0.05 kg grid', () => {
  it('still shows as pounds (320 lb = 145.15 kg)', () => {
    expect(displayWeight(toKg(320, 'lb'), 'kg')).toBe(145);
  });
});

describe('database timestamps on the phone (Hermes reads no microseconds)', () => {
  it('orders records, series and sessions, and keeps earlier points', () => {
    const real = Date.parse;
    const spy = vi.spyOn(Date, 'parse').mockImplementation((s) => (/\.\d{4,}/.test(s) ? Number.NaN : real(s)));
    try {
      const later = at('2026-12-01 10:00:00.123456+00', 110);
      const earlier = at('2026-12-01 09:00:00.654321+00', 100);
      expect(replayRecords([later, earlier]).prs.get(later.id)!.length).toBeGreaterThan(0);
      const history = strengthSeriesAll([later, earlier]);
      expect(history.get(EX_A)!.map((p) => p.logId)).toEqual([earlier.id, later.id]);
      expect(exerciseSessions([earlier, later], EX_A, 'UTC', 5).map((x) => x.logId)).toEqual([later.id, earlier.id]);
      expect(weightRecords(later, history, 'UTC').size).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });
});
