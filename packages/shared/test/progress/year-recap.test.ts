import { describe, expect, it } from 'vitest';
import { replayRecords } from '../../src/awards/history';
import { streakWeeks, weekKey } from '../../src/awards/streak';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import {
  goalLine,
  goalProgress,
  parseRecapGoal,
  parseYearRecap,
  perWeek,
  recapCars,
  recapCards,
  recapOfferDue,
  recapShareCard,
  recapSummary,
  recapText,
  recapYearOn,
  stepGoal,
  suggestedGoal,
  trainingPersonality,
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

  it('puts a workout in the year of its local finish day', () => {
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
  };
}

function little(): YearRecap {
  return {
    ...full(),
    workouts: 3,
    months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3],
    startedMonth: 11,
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

describe('trainingPersonality', () => {
  const base = (): YearRecap => ({ ...full(), prCount: 0, weeks: 'y'.repeat(20) + 'n'.repeat(33), starts: { before9: 0, from19: 0, morning: 0, afternoon: 142, evening: 0 } });
  it('is left out under 10 workouts', () => {
    expect(trainingPersonality(little())).toBeNull();
    expect(trainingPersonality({ ...base(), workouts: 9 })).toBeNull();
  });
  it('takes the first rule that matches, in order', () => {
    expect(trainingPersonality({ ...base(), prCount: 29 })?.name).toBe('Record Breaker');
    expect(trainingPersonality({ ...base(), prCount: 28, weeks: 'y'.repeat(40) + 'n'.repeat(13) })?.name).toBe('Steady One');
    expect(trainingPersonality({ ...base(), starts: { ...base().starts, before9: 71 } })?.name).toBe('Early Bird');
    expect(trainingPersonality({ ...base(), starts: { ...base().starts, from19: 71 } })?.name).toBe('Night Owl');
    expect(trainingPersonality({ ...base(), comeback: true })?.name).toBe('Comeback');
    expect(trainingPersonality(base())).toEqual({ key: 'allround', name: 'All-Rounder', sticker: 'bull' });
  });
  it('Steady One counts only the weeks since the client started', () => {
    expect(trainingPersonality({ ...base(), weeks: 'n'.repeat(45) + 'yyyyyyyn', spanWeeks: 8 })?.name).toBe('Steady One');
  });
});

describe('recapCars', () => {
  it('lifted ÷ 1,500 kg (lb: ÷ 3,300 lb), rounded; left out under 2 cars', () => {
    expect(recapCars(full(), 'kg')).toBe(123);
    expect(recapCars(full(), 'lb')).toBe(123);
    expect(recapCars({ ...full(), liftedKg: 2200 }, 'kg')).toBe(null);
    expect(recapCars({ ...full(), liftedKg: 2300 }, 'kg')).toBe(2);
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
    expect(goalLine(150, 142)).toBe('A bit more than this year’s 142. About 3 a week.');
    expect(goalLine(12, 3)).toBe('One a month. Build from here.');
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

describe('perWeek', () => {
  it('is per week since the client started in the year', () => {
    expect(perWeek(full())).toBe(2.7);
    expect(perWeek(little())).toBe(1);
  });
});

describe('recapCards', () => {
  it('a full year has all ten cards', () => {
    expect(recapCards(full())).toEqual(['intro', 'workouts', 'lifted', 'prs', 'streak', 'stickers', 'favourite', 'personality', 'goal', 'share']);
  });
  it('little data: five cards, only with real numbers', () => {
    expect(recapCards(little())).toEqual(['intro', 'workouts', 'lifted', 'goal', 'share']);
    expect(recapCards({ ...little(), liftedKg: 0 })).toEqual(['intro', 'workouts', 'goal', 'share']);
  });
});

describe('recapText', () => {
  it('has the drawing words for a full year, in kg', () => {
    const t = recapText(full(), 'kg');
    expect(t.title).toBe('Your 2026');
    expect(t.intro.line).toBe('142 workouts, 18 stickers and one new you.');
    expect(t.workouts).toMatchObject({ big: '142', heading: 'workouts finished.', accent: 'That’s 2.7 a week.', line: 'October was your biggest month: 14.', topMonth: 9 });
    expect(t.lifted).toMatchObject({ value: '184,320', unit: 'kg', heading: 'That’s about', accent: '123 cars.', cars: 123 });
    expect(t.lifted.line).toBe('One car = 1,500 kg, a typical family car. Every weight × rep you logged, added up.');
    expect(t.prs).toMatchObject({ big: '27', heading: 'times you beat', accent: 'your old self.', line: 'Your three biggest jumps:' });
    expect(t.prs.rows).toEqual([
      { name: 'Barbell Squat', gain: '+20 kg', fromTo: '100 → 120 kg' },
      { name: 'Barbell Deadlift', gain: '+25 kg', fromTo: '125 → 150 kg' },
      { name: 'Bench Press', gain: '+15 kg', fromTo: '70 → 85 kg' },
    ]);
    expect(t.streak).toMatchObject({ big: '11', unit: 'weeks', line: '8 September to 23 November. You trained in 46 of 53 weeks.' });
    expect(t.stickers).toMatchObject({ big: '18', heading: 'stickers for your zoo,', accent: '4 of them shiny.', line: 'The first one: Quokka, in February.' });
    expect(t.stickers?.keys).toHaveLength(5);
    expect(t.favourite).toEqual({ kicker: 'Your favourite', big: '61', unit: 'times', name: 'Barbell Squat', line: 'In more workouts than anything else. Runner-up: Barbell Deadlift, 48.' });
    expect(t.personality).toMatchObject({ accent: 'Steady One', chips: ['Mostly mornings', '2.7 a week'], sticker: 'giant-tortoise' });
    expect(t.goal).toMatchObject({ kicker: 'Next up: 2027', suggested: 150, unit: 'workouts in 2027' });
  });

  it('in lb, rounded like the app, with the same cars', () => {
    const t = recapText(full(), 'lb');
    expect(t.lifted).toMatchObject({ value: '406,356', unit: 'lb', accent: '123 cars.' });
    expect(t.lifted.line).toMatch(/^One car = 3,300 lb,/);
    expect(t.prs.rows[0]).toEqual({ name: 'Barbell Squat', gain: '+45 lb', fromTo: '220 → 265 lb' });
  });

  it('little data reads right, with singulars', () => {
    const t = recapText(little(), 'kg');
    expect(t.intro.line).toBe('3 workouts. A real start.');
    expect(t.workouts).toMatchObject({ accent: 'Every one counts.', line: 'You started in December.' });
    expect(t.lifted).toMatchObject({ value: '1,020', heading: 'lifted in your first weeks.', accent: null, cars: null });
    expect(t.personality).toBeNull();
    expect(t.goal.suggested).toBe(12);
    const one = recapText({ ...little(), workouts: 1, months: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], startedMonth: null, prCount: 1 }, 'kg');
    expect(one.workouts.heading).toBe('workout finished.');
    expect(one.workouts.line).toBe('It was in March.');
    expect(one.lifted.heading).toBe('lifted in 2026.');
    expect(one.prs.heading).toBe('time you beat');
    expect(one.prs.line).toBeNull();
    expect(recapText({ ...little(), startedMonth: null }, 'kg').workouts.line).toBe('All of them in December.');
  });

  it('sticker and favourite wording follow the counts', () => {
    const f = full();
    const s = recapText({ ...f, stickers: { count: 1, shiny: 0, keys: ['quokka'], first: { key: 'quokka', name: 'Quokka', month: 1 } } }, 'kg').stickers;
    expect(s).toMatchObject({ heading: 'sticker for your zoo.', accent: null, line: 'It’s the Quokka, from February.' });
    const tie = recapText({ ...f, favourite: { name: 'Barbell Squat', workouts: 48, runnerUp: { name: 'Barbell Deadlift', workouts: 48 } } }, 'kg');
    expect(tie.favourite?.line).toBe('In as many workouts as anything else. Runner-up: Barbell Deadlift, 48.');
  });
});

describe('recapSummary', () => {
  it('offer and Progress card, full year', () => {
    const s = recapSummary(full(), 'kg');
    expect(s.offer).toMatchObject({ heading: 'Your 2026,', accent: 'in 10 cards.', line: '142 workouts, 27 personal bests, one training personality. About a minute.' });
    expect(s.progress.line).toBe('142 workouts · 123 cars lifted · The Steady One');
    expect(s.sticker).toBe('giant-tortoise');
  });
  it('little data', () => {
    const s = recapSummary(little(), 'kg');
    expect(s.offer.accent).toBe('in 5 cards.');
    expect(s.offer.line).toBe('3 workouts. About a minute.');
    expect(s.progress.line).toBe('3 workouts, 1,020 kg lifted.');
    expect(s.sticker).toBeNull();
    expect(recapSummary({ ...little(), workouts: 1, liftedKg: 0 }, 'kg').progress.line).toBe('1 workout.');
  });
});

describe('recapShareCard', () => {
  it('a full year; never a name, body numbers or dates', () => {
    const c = recapShareCard(full(), 'kg');
    expect(c).toEqual({
      brand: 'Sovafit',
      title: 'MY 2026',
      big: '142',
      bigLabel: 'workouts',
      cells: [
        { value: '184,320 kg', label: 'lifted · about 123 cars' },
        { value: '11 weeks', label: 'longest streak' },
        { value: '27', label: 'personal bests' },
        { value: '18', label: 'stickers' },
      ],
      pill: 'The Steady One · Barbell Squat ×61',
      weeks: WEEKS,
      stickerKeys: ['giant-tortoise', 'quokka'],
    });
    expect(JSON.stringify(c)).not.toMatch(/September|November|2026-/);
  });
  it('little data: only real numbers, and a wish for next year', () => {
    const c = recapShareCard(little(), 'lb');
    expect(c.cells).toEqual([{ value: '2,249 lb', label: 'lifted' }]);
    expect(c.pill).toBe('Here’s to more in 2027');
    expect(c.stickerKeys).toEqual([]);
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
