import { describe, expect, it } from 'vitest';
import { replayRecords } from '../../src/awards/history';
import { streakWeeks, weekKey } from '../../src/awards/streak';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import {
  goalLine,
  goalProgress,
  hipposLifted,
  parseRecapGoal,
  parseYearRecap,
  barStages,
  recapOfferDue,
  recapStages,
  recapSummary,
  recapTrailCard,
  recapWords,
  recapYearOn,
  stepGoal,
  suggestedGoal,
  trailAnimal,
  yearRecap,
  type RecapSticker,
  type YearRecap,
} from '../../src/progress/year-recap';
import { mkLog, type S } from '../awards/helpers';

const SQUAT = '00000000-0000-4000-8000-000000000001';
const DEAD = '00000000-0000-4000-8000-000000000002';
const BENCH = '00000000-0000-4000-8000-000000000003';
const NAMES: Record<string, string> = { [SQUAT]: 'Barbell Squat', [DEAD]: 'Barbell Deadlift', [BENCH]: 'Bench Press' };

/** A finished log at `at` (UTC) with these exercises, named as in the app. */
function log(at: string, exercises: Array<[string, S[]]>): WorkoutLogDoc {
  const l = mkLog(exercises.map(([exerciseId, sets]) => ({ exerciseId, sets })), { startedAt: at, finishedAt: at, lastActivityAt: at });
  for (const b of l.blocks) for (const e of b.exercises) e.exerciseName = NAMES[e.exerciseId] ?? 'Lift';
  return l;
}

const sticker = (key: string, firstEarnedAt: string, shiny = false): RecapSticker => ({ key, shiny, firstEarnedAt });

const UTC = 'UTC';

describe('recapYearOn', () => {
  it('is last year, all through January', () => {
    expect(recapYearOn('2027-01-01')).toBe(2026);
    expect(recapYearOn('2027-01-31')).toBe(2026);
  });
  it('works the following year too (no year written in)', () => {
    expect(recapYearOn('2028-01-15')).toBe(2027);
    expect(recapYearOn('2031-01-02')).toBe(2030);
  });
  it('is null outside January', () => {
    expect(recapYearOn('2027-02-01')).toBeNull();
    expect(recapYearOn('2026-12-31')).toBeNull();
    expect(recapYearOn('2027-06-15')).toBeNull();
    expect(recapYearOn('not a date')).toBeNull();
  });
});

describe('recapOfferDue', () => {
  it('on 1 January waits for the New Year greeting to close', () => {
    expect(recapOfferDue({ today: '2027-01-01', greetingClosed: false, offeredYear: null })).toBe(false);
    expect(recapOfferDue({ today: '2027-01-01', greetingClosed: true, offeredYear: null })).toBe(true);
  });
  it('later in January offers on app open, once a year', () => {
    expect(recapOfferDue({ today: '2027-01-09', greetingClosed: false, offeredYear: null })).toBe(true);
    expect(recapOfferDue({ today: '2027-01-09', greetingClosed: false, offeredYear: 2026 })).toBe(false);
    expect(recapOfferDue({ today: '2028-01-09', greetingClosed: false, offeredYear: 2026 })).toBe(true);
  });
  it('never outside January', () => {
    expect(recapOfferDue({ today: '2027-02-01', greetingClosed: true, offeredYear: null })).toBe(false);
  });
});

describe('yearRecap', () => {
  it('is null with no workout in the year (no offer, no card)', () => {
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: [], stickers: [] })).toBeNull();
    const other = [log('2025-06-01T10:00:00Z', [[SQUAT, [{ w: 100, r: 5 }]]]), log('2027-01-01T10:00:00Z', [[SQUAT, [{ w: 100, r: 5 }]]])];
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: other, stickers: [] })).toBeNull();
  });

  it('puts a workout in the year of its local start day', () => {
    // 1 January 2027 at 03:00 UTC is still 31 December 2026 in Los Angeles.
    const l = log('2027-01-01T03:00:00Z', [[SQUAT, [{ w: 100, r: 5 }]]]);
    expect(yearRecap({ year: 2026, timeZone: 'America/Los_Angeles', logs: [l], stickers: [] })?.workouts).toBe(1);
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: [l], stickers: [] })).toBeNull();
    expect(yearRecap({ year: 2027, timeZone: UTC, logs: [l], stickers: [] })?.workouts).toBe(1);
  });

  it('counts workouts and weight per local month', () => {
    const logs = [
      log('2026-01-10T10:00:00Z', [[SQUAT, [{ w: 100, r: 5 }]]]),
      log('2026-10-10T10:00:00Z', [[SQUAT, [{ w: 100, r: 5 }]]]),
      log('2026-10-12T10:00:00Z', [[SQUAT, [{ w: 100, r: 10 }]]]),
      log('2026-11-12T10:00:00Z', [[SQUAT, [{ w: 100, r: 1 }]]]),
    ];
    const r = yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] }) as YearRecap;
    expect(r.workouts).toBe(4);
    expect(r.months).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1, 0]);
    expect(r.liftedKg).toBe(2100);
    expect(r.liftedByMonth[9]).toBe(1500);
  });

  it('counts the personal bests set in the year, the same way as the awards', () => {
    const logs = [
      log('2025-12-01T10:00:00Z', [[SQUAT, [{ w: 90, r: 5 }]]]),
      log('2026-01-05T10:00:00Z', [[SQUAT, [{ w: 100, r: 5 }]]]),
      log('2026-02-05T10:00:00Z', [[SQUAT, [{ w: 110, r: 5 }]]]),
      log('2027-01-05T10:00:00Z', [[SQUAT, [{ w: 150, r: 5 }]]]),
    ];
    const { prs } = replayRecords(logs);
    const expected = (prs.get(logs[1]?.id ?? '')?.length ?? 0) + (prs.get(logs[2]?.id ?? '')?.length ?? 0);
    expect(expected).toBeGreaterThan(0);
    expect(yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] })?.prCount).toBe(expected);
  });

  it('biggest jumps: most weight added, best at year end against the best before it', () => {
    const logs = [
      log('2025-11-01T10:00:00Z', [[DEAD, [{ w: 125, r: 3 }]], [BENCH, [{ w: 70, r: 5 }]]]),
      log('2026-01-05T10:00:00Z', [[SQUAT, [{ w: 100, r: 3 }]]]),
      log('2026-03-05T10:00:00Z', [[SQUAT, [{ w: 110, r: 3 }]], [DEAD, [{ w: 150, r: 2 }]], [BENCH, [{ w: 72.5, r: 5 }]]]),
      log('2026-06-05T10:00:00Z', [[SQUAT, [{ w: 120, r: 3 }]]]),
      // After the year: never counted.
      log('2027-01-02T10:00:00Z', [[BENCH, [{ w: 200, r: 1 }]]]),
    ];
    const r = yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] }) as YearRecap;
    expect(r.jumps.map((j) => [j.name, j.nowKg, j.nowReps, j.wasKg, j.wasMonth])).toEqual([
      ['Barbell Deadlift', 150, 2, 125, null],
      ['Barbell Squat', 120, 3, 100, 0],
      ['Bench Press', 72.5, 5, 70, null],
    ]);
  });

  it('a lift that did not go up is no jump', () => {
    const logs = [log('2025-11-01T10:00:00Z', [[DEAD, [{ w: 150, r: 3 }]]]), log('2026-03-05T10:00:00Z', [[DEAD, [{ w: 140, r: 8 }]]])];
    expect(yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] })?.jumps).toEqual([]);
  });

  it('longest streak: weeks in a row with a workout, inside the year, as streakWeeks counts them', () => {
    const days = ['2026-03-02', '2026-03-10', '2026-03-18', '2026-09-08', '2026-09-15', '2026-09-22', '2026-09-29', '2026-10-06'];
    const logs = days.map((d) => log(`${d}T10:00:00Z`, [[SQUAT, [{ w: 60, r: 5 }]]]));
    const r = yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] }) as YearRecap;
    expect(r.streak).toEqual({ weeks: 5, from: '2026-09-08', to: '2026-10-06' });
    const keys = logs.map((l) => weekKey(l.finishedAt as string, UTC));
    expect(r.streak?.weeks).toBe(streakWeeks(keys, '2099-01-05').best);
  });

  it('no streak under 2 weeks', () => {
    const logs = [log('2026-03-02T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]]), log('2026-05-02T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]])];
    expect(yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] })?.streak).toBeNull();
  });

  it('stickers first earned in the year, in earning order, with the shiny count', () => {
    const logs = [log('2026-03-02T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]])];
    const stickers = [
      sticker('moose', '2026-04-01T10:00:00Z', true),
      sticker('quokka', '2026-02-01T10:00:00Z'),
      sticker('walrus', '2025-12-01T10:00:00Z', true),
      sticker('cat', '2027-01-01T10:00:00Z'),
    ];
    const r = yearRecap({ year: 2026, timeZone: UTC, logs, stickers }) as YearRecap;
    expect(r.stickers).toEqual({ count: 2, shiny: 1, keys: ['quokka', 'moose'], first: { key: 'quokka', name: 'Quokka', month: 1 } });
  });

  it('favourite exercise: most workouts, then more sets, then name; with the runner-up', () => {
    const logs = [
      log('2026-03-01T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]], [DEAD, [{ w: 60, r: 5 }, { w: 60, r: 5 }]]]),
      log('2026-03-02T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]], [DEAD, [{ w: 60, r: 5 }]]]),
      log('2026-03-03T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]], [DEAD, [{ w: 60, r: 5 }]], [BENCH, [{ w: 60, r: 5 }]]]),
      // Not done (no ticked set): does not count.
      log('2026-03-04T10:00:00Z', [[SQUAT, [{ w: 60, r: 5, done: false }]], [BENCH, [{ w: 60, r: 5 }]]]),
    ];
    const r = yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] }) as YearRecap;
    expect(r.favourite).toEqual({ name: 'Barbell Deadlift', workouts: 3, runnerUp: { name: 'Barbell Squat', workouts: 3 } });
  });

  it('no favourite under 3 workouts of it', () => {
    const logs = [log('2026-03-01T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]]), log('2026-03-02T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]])];
    expect(yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] })?.favourite).toBeNull();
  });

  it('knows when the first workout ever was in the year', () => {
    const l = log('2026-12-10T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]]);
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: [l], stickers: [] })?.startedMonth).toBe(11);
    const before = log('2025-12-10T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]]);
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: [before, l], stickers: [] })?.startedMonth).toBeNull();
  });

  it('a workout started on 31 December counts for that year, even when it finished after midnight', () => {
    const l = { ...log('2027-01-01T00:30:00Z', [[SQUAT, [{ w: 60, r: 5 }]]]), startedAt: '2026-12-31T23:20:00Z' };
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: [l], stickers: [] })?.months[11]).toBe(1);
    expect(yearRecap({ year: 2027, timeZone: UTC, logs: [l], stickers: [] })).toBeNull();
  });

  it('muscle split: share of done sets by muscle group, top three; left out under 30 sets', () => {
    const sets = (n: number) => Array.from({ length: n }, () => ({ w: 60, r: 5 }));
    const logs = [log('2026-03-01T10:00:00Z', [[SQUAT, sets(12)], [DEAD, sets(6)], [BENCH, sets(8)]]), log('2026-03-03T10:00:00Z', [[SQUAT, sets(4)], [BENCH, sets(2)]])];
    const muscles = { [SQUAT]: 'quadriceps', [DEAD]: 'lower back', [BENCH]: 'chest' };
    expect(yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [], muscles })?.muscles).toEqual([
      { group: 'Legs', pct: 50 },
      { group: 'Chest', pct: 31 },
      { group: 'Back', pct: 19 },
    ]);
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: logs.slice(0, 1), stickers: [], muscles })?.muscles).toBeNull();
    expect(yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] })?.muscles).toBeNull();
  });

  it('the first workout of the year, on the local day', () => {
    const a = log('2026-01-06T02:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]]);
    const b = log('2026-03-01T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]]);
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: [b, a], stickers: [] })?.firstDay).toBe('2026-01-06');
    expect(yearRecap({ year: 2026, timeZone: 'America/New_York', logs: [b, a], stickers: [] })?.firstDay).toBe('2026-01-05');
  });

  it('time trained: each workout start to finish, at most 3 hours each', () => {
    const at = (start: string, end: string) => ({ ...log(end, [[SQUAT, [{ w: 60, r: 5 }]]]), startedAt: start });
    const logs = [at('2026-02-01T10:00:00Z', '2026-02-01T10:50:00Z'), at('2026-02-02T10:00:00Z', '2026-02-02T18:00:00Z')];
    expect(yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] })?.trainedS).toBe(50 * 60 + 3 * 3600);
  });

  it('skips logs that are not finished', () => {
    const l = { ...log('2026-03-01T10:00:00Z', [[SQUAT, [{ w: 60, r: 5 }]]]), status: 'in_progress' as const, finishedAt: null };
    expect(yearRecap({ year: 2026, timeZone: UTC, logs: [l], stickers: [] })).toBeNull();
  });
});

/** A full year like the drawing. */
const WEEKS = 'yyyyynyyyynyyyyyynyynyyyyyyyyyyyyyssssssssssyyyyyynnn'.slice(0, 53);
function full(): YearRecap {
  return {
    year: 2026,
    workouts: 142,
    months: [9, 11, 13, 12, 13, 10, 8, 12, 13, 14, 14, 12],
    startedMonth: null,
    firstDay: '2026-02-03',
    trainedS: 118 * 3600 + 600,
    liftedKg: 184320,
    liftedByMonth: [0, 0, 0, 0, 0, 0, 0, 0, 0, 19240, 0, 0],
    prCount: 27,
    jumps: [
      { name: 'Barbell Squat', nowKg: 120, nowReps: 3, wasKg: 100, wasMonth: 0 },
      { name: 'Barbell Deadlift', nowKg: 150, nowReps: 2, wasKg: 125, wasMonth: null },
      { name: 'Bench Press', nowKg: 85, nowReps: 5, wasKg: 70, wasMonth: null },
    ],
    streak: { weeks: 11, from: '2026-09-08', to: '2026-11-23' },
    stickers: { count: 18, shiny: 4, keys: ['quokka', 'moose', 'walrus', 'lion', 'allosaurus', 'cat'], first: { key: 'quokka', name: 'Quokka', month: 1 } },
    favourite: { name: 'Barbell Squat', workouts: 61, runnerUp: { name: 'Barbell Deadlift', workouts: 48 } },
    weeks: WEEKS,
    spanWeeks: 53,
    starts: { before9: 30, from19: 20, morning: 80, afternoon: 20, evening: 42 },
    comeback: false,
    muscles: [
      { group: 'Legs', pct: 38 },
      { group: 'Back', pct: 24 },
      { group: 'Chest', pct: 18 },
    ],
  };
}

function little(): YearRecap {
  return {
    ...full(),
    workouts: 3,
    months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3],
    startedMonth: 11,
    firstDay: '2026-12-08',
    trainedS: 3 * 45 * 60,
    liftedKg: 1020,
    liftedByMonth: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1020],
    prCount: 0,
    jumps: [],
    streak: null,
    stickers: null,
    favourite: null,
    weeks: 'n'.repeat(50) + 'yyn',
    spanWeeks: 3,
    starts: { before9: 0, from19: 0, morning: 3, afternoon: 0, evening: 0 },
    muscles: null,
  };
}

describe('yearRecap: the year week by week', () => {
  it('marks trained weeks and the longest streak, over every Monday of the year', () => {
    const days = ['2026-03-02', '2026-03-10', '2026-03-18', '2026-03-24'];
    const logs = days.map((d) => log(`${d}T10:00:00Z`, [[SQUAT, [{ w: 60, r: 5 }]]]));
    const r = yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] }) as YearRecap;
    // 2026 starts on a Thursday: the grid runs from Monday 29 December 2025 to Monday 28 December 2026.
    expect(r.weeks).toHaveLength(53);
    expect(r.weeks.slice(9, 13)).toBe('ssss');
    expect([...r.weeks].filter((c) => c !== 'n')).toHaveLength(4);
    expect(r.spanWeeks).toBe(53 - 9);
  });
  it('counts start times in the client’s zone, and a comeback', () => {
    const early = Array.from({ length: 3 }, (_, i) => log(`2026-01-0${i + 5}T07:00:00Z`, [[SQUAT, [{ w: 60, r: 5 }]]]));
    const late = Array.from({ length: 10 }, (_, i) => log(`2026-06-${String(i + 10)}T20:00:00Z`, [[SQUAT, [{ w: 60, r: 5 }]]]));
    const r = yearRecap({ year: 2026, timeZone: UTC, logs: [...early, ...late], stickers: [] }) as YearRecap;
    expect(r.starts).toEqual({ before9: 3, from19: 10, morning: 3, afternoon: 0, evening: 10 });
    expect(r.comeback).toBe(true);
    const r2 = yearRecap({ year: 2026, timeZone: UTC, logs: [...early, ...late.slice(0, 9)], stickers: [] }) as YearRecap;
    expect(r2.comeback).toBe(false);
  });
});


describe('trailAnimal', () => {
  const base = (): YearRecap => ({ ...full(), prCount: 0, weeks: 'y'.repeat(20) + 'n'.repeat(33), starts: { before9: 0, from19: 0, morning: 0, afternoon: 142, evening: 0 } });
  it('is left out under 10 workouts', () => {
    expect(trailAnimal(little())).toBeNull();
    expect(trailAnimal({ ...base(), workouts: 9 })).toBeNull();
  });
  it('takes the first rule that matches, in order, with sticker art the app has', () => {
    expect(trailAnimal({ ...base(), prCount: 29 })).toMatchObject({ key: 'record', name: 'Boulder the Heavy Lifter', mascot: 'heavy-lifter' });
    expect(trailAnimal({ ...base(), prCount: 28, weeks: 'y'.repeat(40) + 'n'.repeat(13) })).toMatchObject({ key: 'steady', name: 'Tally the Streak Keeper', mascot: 'streak-keeper' });
    expect(trailAnimal({ ...base(), starts: { ...base().starts, before9: 71 } })).toMatchObject({ key: 'early', name: 'Pip the Early Bird', mascot: 'early-bird' });
    expect(trailAnimal({ ...base(), starts: { ...base().starts, from19: 71 } })).toMatchObject({ key: 'night', name: 'Nox the Night Trainer', mascot: 'night-trainer' });
    expect(trailAnimal({ ...base(), comeback: true })).toMatchObject({ key: 'comeback', name: 'Rally the Comeback', mascot: 'comeback' });
    expect(trailAnimal(base())).toMatchObject({ key: 'allround', name: 'Kit the All-rounder', mascot: 'all-rounder' });
  });
  it('a mid-year joiner counts weeks from their first week of the year, even with workouts before it', () => {
    const logs = ['2025-05-04', '2026-09-07', '2026-09-14'].map((d) => log(`${d}T10:00:00Z`, [[SQUAT, [{ w: 60, r: 5 }]]]));
    const r = yearRecap({ year: 2026, timeZone: UTC, logs, stickers: [] }) as YearRecap;
    expect(r.spanWeeks).toBe(53 - 36);
  });
  it('Steady counts only the weeks since the client started', () => {
    expect(trailAnimal({ ...base(), weeks: 'n'.repeat(45) + 'yyyyyyyn', spanWeeks: 8 })?.key).toBe('steady');
  });
  it('says why, with the client’s own numbers', () => {
    expect(trailAnimal(full())?.why).toBe('46 of 53 weeks on the trail. A new mark, week after week.');
    expect(trailAnimal({ ...base(), prCount: 29 })?.why).toBe('29 personal bests in 142 workouts. Always raising the bar.');
    expect(trailAnimal({ ...base(), starts: { ...base().starts, before9: 71 } })?.why).toBe('50% of your workouts started before 9:00. Up with the sun.');
  });
});

describe('hipposLifted', () => {
  it('lifted ÷ the lift ladder hippo (1,500 kg), worded as the ladder words it; left out under 2', () => {
    expect(hipposLifted(full())).toBe('123');
    expect(hipposLifted({ ...full(), liftedKg: 2200 })).toBeNull();
    expect(hipposLifted({ ...full(), liftedKg: 3600 })).toBe('2.4');
  });
});

describe('goal', () => {
  it('suggests 5% more, rounded up to 10, at least one a month', () => {
    expect(suggestedGoal(142)).toBe(150);
    expect(suggestedGoal(3)).toBe(12);
    expect(suggestedGoal(0)).toBe(12);
    expect(suggestedGoal(200)).toBe(210);
  });
  it('− / + change it by 10, by 2 under 20, never below 2', () => {
    expect(stepGoal(150, 1)).toBe(160);
    expect(stepGoal(150, -1)).toBe(140);
    expect(stepGoal(12, 1)).toBe(14);
    expect(stepGoal(20, -1)).toBe(18);
    expect(stepGoal(20, 1)).toBe(30);
    expect(stepGoal(2, -1)).toBe(2);
  });
  it('says what the goal means', () => {
    expect(goalLine(150, 142)).toBe('A little above this year’s 142. About 3 a week.');
    expect(goalLine(12, 3)).toBe('One a month. A good next step.');
    expect(goalLine(142, 142)).toBe('The same as this year. About 3 a week.');
    expect(goalLine(30, 40)).toBe('About 2.5 a month.');
  });
  it('shows on Progress with the count so far', () => {
    expect(goalProgress({ year: 2027, workouts: 150 }, 6)).toEqual({ title: '2027 goal: 150 workouts', sub: '6 done · on this phone only', fraction: 0.04 });
    expect(goalProgress({ year: 2027, workouts: 10 }, 12).fraction).toBe(1);
  });
  it('reads back a saved goal', () => {
    expect(parseRecapGoal({ year: 2027, workouts: 150 })).toEqual({ year: 2027, workouts: 150 });
    expect(parseRecapGoal({ year: 2027, workouts: 0 })).toBeNull();
    expect(parseRecapGoal('150')).toBeNull();
  });
});

describe('recapStages', () => {
  it('a full year: the stages with a real number, the goal, the summit, the animal, then the trail card', () => {
    const s = recapStages(full());
    expect(s).toEqual(['base', 'trail', 'streak', 'hours', 'carried', 'bests', 'goto', 'strong', 'finds', 'goal', 'summit', 'animal', 'card']);
    expect(barStages(s)).toHaveLength(12);
  });
  it('little data: five stages, the trail card counted in the bar', () => {
    const s = recapStages(little());
    expect(s).toEqual(['base', 'trail', 'carried', 'goal', 'card']);
    expect(barStages(s)).toEqual(s);
    expect(recapStages({ ...little(), liftedKg: 0 })).toEqual(['base', 'trail', 'goal', 'card']);
  });
  it('leaves out under 5 hours', () => {
    expect(recapStages({ ...full(), trainedS: 4 * 3600 })).not.toContain('hours');
  });
});

describe('recapWords', () => {
  it('has the drawing words for a full year, in kg', () => {
    const w = recapWords(full(), 'kg');
    expect(w.title).toBe('Your 2026');
    expect(w.stage.base).toBe('Base camp');
    expect([w.marker('base'), w.marker('carried'), w.marker('goal'), w.marker('summit'), w.marker('card')]).toEqual(['400 m', '2,000 m', '4,000 m', 'Summit', 'Summit']);
    expect(w.base).toMatchObject({ kicker: 'Your first workout of 2026:', heading: 'Tuesday', accent: '3 February', line: 'Boots on. The climb began.' });
    expect(w.base.saved).toEqual({ kicker: 'The climb began in', heading: 'Week 6', accent: 'of 2026', line: 'Boots on. Base camp reached.' });
    expect(w.trail).toMatchObject({ heading: 'You built a whole', accent: 'mountain range.', big: '142', unit: 'workouts', line: 'October was your highest peak:', bold: '14', top: 9 });
    expect(w.streak).toMatchObject({ heading: 'You kept showing up.', big: '46', unit: 'of 53 weeks', line: 'Every week since your first workout, nearly.', chip: 'Longest run: 11 weeks in a row' });
    expect(w.hours).toMatchObject({ heading: 'That’s about', accent: '4 full days', after: ' on the mountain.', days: 4, big: '118', unit: 'hours', line: 'About 50 minutes a workout.', bold: '50 minutes' });
    expect(w.carried).toEqual({ heading: 'You carried about', accent: 'hippos.', big: '123', unit: null, sticker: 'hippo', line: '184,320 kg lifted in all. One hippo = 1,500 kg, like the hippo in your lift ladder.' });
    expect(w.bests).toMatchObject({ heading: 'You kept finding', accent: 'new heights.', big: '27', unit: 'personal bests' });
    expect(w.bests.rows).toEqual([
      { name: 'Barbell Squat', gain: '+20 kg', fromTo: '100 → 120 kg' },
      { name: 'Barbell Deadlift', gain: '+25 kg', fromTo: '125 → 150 kg' },
    ]);
    expect(w.goto).toEqual({ kicker: 'Your go-to, in 61 workouts:', name: 'Barbell Squat', line: 'Runner-up: Barbell Deadlift, 48.' });
    expect(w.strong).toEqual({ heading: 'Legs did the', accent: 'heavy climbing.', rows: full().muscles, line: 'Share of all your sets, by muscle group.' });
    expect(w.finds).toMatchObject({ heading: 'Friends you met', accent: 'on the way.', big: '18', unit: 'stickers', line: '4 of them shiny. The first: Quokka, in February.' });
    expect(w.finds.keys).toHaveLength(5);
    expect(w.goal).toMatchObject({ heading: 'Pick your next peak', accent: 'for 2027.', suggested: 150, unit: 'workouts in 2027' });
    expect(w.summit).toMatchObject({ heading: 'Summit reached.', accent: '2026, done.', line: '142 workouts, 118 hours, 27 new heights.' });
    expect(w.animal).toMatchObject({ kicker: 'On the mountain, you are…', heading: 'Tally,', accent: 'the Streak Keeper.', mascot: 'streak-keeper', locked: '? ? ?', fine: 'Just for this story. It isn’t a sticker and doesn’t go in your zoo.' });
  });

  it('in lb, rounded like the app, with the same hippos', () => {
    const w = recapWords(full(), 'lb');
    expect(w.carried).toMatchObject({ big: '123', line: '406,356 lb lifted in all. One hippo = 3,300 lb, like the hippo in your lift ladder.' });
    expect(w.bests.rows[0]).toEqual({ name: 'Barbell Squat', gain: '+45 lb', fromTo: '220 → 265 lb' });
  });

  it('little data reads right, with singulars', () => {
    const w = recapWords(little(), 'kg');
    expect(w.base).toMatchObject({ heading: 'Tuesday', accent: '8 December', line: 'Your very first workout. The climb began.' });
    expect(w.trail).toMatchObject({ heading: 'You reached the trail', accent: 'in December.', big: '3', line: null });
    expect(w.carried).toMatchObject({ heading: 'Quite a backpack', accent: 'you carried.', big: '1,020', unit: 'kg', sticker: null, line: 'All your weight × reps, added up.' });
    expect([w.marker('carried'), w.marker('goal'), w.marker('card')]).toEqual(['1,200 m', 'Next peak', 'Summit']);
    expect(w.animal).toBeNull();
    expect(w.goal.suggested).toBe(12);
    const one = recapWords({ ...little(), workouts: 1, prCount: 1, startedMonth: null, firstDay: '2026-03-04', trainedS: 20 * 3600 }, 'kg');
    expect(one.trail).toMatchObject({ heading: 'You kept a foot', accent: 'on the trail.', unit: 'workout' });
    expect(one.base.line).toBe('Boots on. The climb began.');
    expect(one.bests.unit).toBe('personal best');
    expect(one.hours).toMatchObject({ heading: 'Hours on', accent: 'the mountain.', after: '', days: 0 });
    expect(one.summit.line).toBe('1 workout, 20 hours, 1 new height.');
    expect(recapWords({ ...full(), firstDay: '2026-01-02' }, 'kg').base.line).toBe('Boots on, first week. You planted the flag early.');
  });

  it('sticker, favourite and streak wording follow the counts', () => {
    const f = full();
    expect(recapWords({ ...f, stickers: { count: 1, shiny: 0, keys: ['quokka'], first: { key: 'quokka', name: 'Quokka', month: 1 } } }, 'kg').finds).toMatchObject({ unit: 'sticker', line: 'Quokka, in February.' });
    expect(recapWords({ ...f, stickers: { ...(f.stickers as NonNullable<YearRecap['stickers']>), shiny: 0 } }, 'kg').finds.line).toBe('The first: Quokka, in February.');
    expect(recapWords({ ...f, favourite: { name: 'Barbell Squat', workouts: 61, runnerUp: null } }, 'kg').goto?.line).toBeNull();
    expect(recapWords({ ...f, weeks: 'y'.repeat(53) }, 'kg').streak?.line).toBe('Every single week since your first workout.');
    expect(recapWords({ ...f, weeks: 'y'.repeat(20) + 'n'.repeat(33) }, 'kg').streak?.line).toBe('Week after week, since your first workout.');
  });
});

describe('recapTrailCard', () => {
  it('a full year; never a name, body numbers or dates', () => {
    const c = recapTrailCard(full(), 'kg');
    expect(c).toEqual({
      kicker: 'My trail animal · 2026',
      name: 'Tally the Streak Keeper',
      about: '46 of 53 weeks on the trail. A new mark, week after week.',
      mascot: 'streak-keeper',
      cells: [
        { value: '142', label: 'WORKOUTS' },
        { value: '46 of 53', label: 'WEEKS TRAINED' },
        { value: '184,320 kg', label: 'LIFTED · ≈ 123 HIPPOS' },
        { value: '27', label: 'PERSONAL BESTS' },
        { value: '118 h', label: 'ON THE MOUNTAIN' },
        { value: '18', label: 'STICKERS' },
      ],
      brand: 'Sovafit',
      footer: 'MY 2026 CLIMB',
      savedNote: 'A look-alike for my year, not a sticker.',
      site: 'sovafit.app',
    });
    expect(JSON.stringify(c)).not.toMatch(/January|February|September|November|2026-/);
  });
  it('little data: First Steps with the owl, only real numbers', () => {
    const c = recapTrailCard(little(), 'lb');
    expect(c).toMatchObject({ kicker: 'Trail starter · 2026', name: 'First Steps', about: 'Three workouts in. The owl saves you a spot at base camp.', mascot: null, savedNote: null });
    expect(c.cells).toEqual([
      { value: '3', label: 'WORKOUTS' },
      { value: '2,249 lb', label: 'LIFTED' },
    ]);
  });
});

describe('recapSummary', () => {
  it('offer, intro and Progress card', () => {
    const s = recapSummary(full());
    expect(s.offer).toMatchObject({ heading: 'Your 2026 climb', accent: 'is ready.', start: 'Start the climb', fine: 'Only you see it. It stays in Progress until 31 January.' });
    expect(s.intro).toMatchObject({ chip: '2026', chipText: 'Your year in Sovafit', heading: 'The climb', accent: 'you made.' });
    expect(s.progress).toMatchObject({ title: 'Your 2026 climb', line: 'Tally the Streak Keeper · 142 workouts', watch: 'Watch again' });
    expect(recapSummary({ ...little(), workouts: 1 }).progress.line).toBe('First Steps · 1 workout');
  });
});

describe('parseYearRecap', () => {
  it('reads back a saved recap and refuses anything else', () => {
    expect(parseYearRecap(JSON.parse(JSON.stringify(full())))).toEqual(full());
    expect(parseYearRecap(null)).toBeNull();
    expect(parseYearRecap({ ...full(), workouts: 0 })).toBeNull();
    expect(parseYearRecap({ ...full(), months: [1, 2] })).toBeNull();
    expect(parseYearRecap({ ...full(), weeks: undefined })).toBeNull();
  });
});
