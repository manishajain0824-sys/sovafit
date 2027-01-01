import { describe, expect, it } from 'vitest';
import { replayRecords } from '../../src/awards/history';
import { streakWeeks, weekKey } from '../../src/awards/streak';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import {
  recapCards,
  recapOfferDue,
  recapShareCard,
  recapSummary,
  recapText,
  recapYearOn,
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
    const expected = prs.get(logs[1].id)!.length + prs.get(logs[2].id)!.length;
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
    stickers: { count: 18, shiny: 4, keys: ['quokka', 'moose', 'walrus'], first: { key: 'quokka', name: 'Quokka', month: 1 } },
    favourite: { name: 'Barbell Squat', workouts: 61, runnerUp: { name: 'Barbell Deadlift', workouts: 48 } },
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
  };
}

describe('recapCards', () => {
  it('a full year has all seven cards', () => {
    expect(recapCards(full())).toEqual(['workouts', 'lifted', 'prs', 'streak', 'stickers', 'favourite', 'share']);
  });
  it('little data: only cards with a real number', () => {
    expect(recapCards(little())).toEqual(['workouts', 'lifted', 'share']);
    expect(recapCards({ ...little(), liftedKg: 0 })).toEqual(['workouts', 'share']);
  });
});

describe('recapText', () => {
  it('has the drawing words for a full year, in kg', () => {
    const t = recapText(full(), 'kg');
    expect(t.title).toBe('Your 2026');
    expect(t.workouts).toEqual({ big: '142', heading: 'workouts finished in 2026', line: 'Your busiest month was October, with 14.' });
    expect(t.lifted).toEqual({ value: '184,320', unit: 'kg', heading: 'lifted in 2026', line: 'Every weight × reps you logged this year, added up.', month: 'October', monthValue: '19,240 kg' });
    expect(t.prs.heading).toBe('personal bests in 2026');
    expect(t.prs.line).toBe('Your three biggest jumps:');
    expect(t.prs.rows).toEqual([
      { name: 'Barbell Squat', value: '120 kg × 3', was: 'Up from 100 kg in January' },
      { name: 'Barbell Deadlift', value: '150 kg × 2', was: 'Up from 125 kg' },
      { name: 'Bench Press', value: '85 kg × 5', was: 'Up from 70 kg' },
    ]);
    expect(t.streak).toEqual({ big: '11', unit: 'weeks', heading: 'in a row with a workout', line: 'From 8 September to 23 November.', note: 'Counted the same way as the streak on Today.' });
    expect(t.stickers).toEqual({ big: '18', heading: 'stickers earned in 2026', line: '4 of them shiny. Your first was the Quokka, in February.' });
    expect(t.favourite).toEqual({ name: 'Barbell Squat', line: 'You did it in 61 workouts, more than any other.', runnerUp: 'Barbell Deadlift · 48 workouts' });
  });

  it('in lb, rounded like the app', () => {
    const t = recapText(full(), 'lb');
    expect(t.lifted.value).toBe('406,356');
    expect(t.lifted.unit).toBe('lb');
    expect(t.prs.rows[0]).toEqual({ name: 'Barbell Squat', value: '265 lb × 3', was: 'Up from 220 lb in January' });
  });

  it('little data reads right, with singulars', () => {
    const t = recapText(little(), 'kg');
    expect(t.workouts.line).toBe('You started in December. A good start.');
    const one = recapText({ ...little(), workouts: 1, months: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], startedMonth: null, prCount: 1 }, 'kg');
    expect(one.workouts.heading).toBe('workout finished in 2026');
    expect(one.workouts.line).toBe('It was in March.');
    expect(one.prs.heading).toBe('personal best in 2026');
    expect(one.prs.line).toBeNull();
    const oneMonth = recapText({ ...little(), startedMonth: null }, 'kg');
    expect(oneMonth.workouts.line).toBe('All of them in December.');
  });

  it('jump and sticker wording follow the counts', () => {
    const f = full();
    expect(recapText({ ...f, jumps: f.jumps.slice(0, 1) }, 'kg').prs.line).toBe('Your biggest jump:');
    expect(recapText({ ...f, jumps: f.jumps.slice(0, 2) }, 'kg').prs.line).toBe('Your two biggest jumps:');
    const s = recapText({ ...f, stickers: { count: 1, shiny: 0, keys: ['quokka'], first: { key: 'quokka', name: 'Quokka', month: 1 } } }, 'kg').stickers;
    expect(s).toEqual({ big: '1', heading: 'sticker earned in 2026', line: 'It was the Quokka, in February.' });
  });

  it('a tied favourite never says "more than any other"', () => {
    const f = full();
    const t = recapText({ ...f, favourite: { name: 'Barbell Squat', workouts: 48, runnerUp: { name: 'Barbell Deadlift', workouts: 48 } } }, 'kg');
    expect(t.favourite.line).toBe('You did it in 48 workouts.');
  });
});

describe('recapSummary', () => {
  it('lists what the year has, for the offer and the Progress card', () => {
    expect(recapSummary(full(), 'kg')).toEqual({
      offer: '142 workouts, 27 personal bests and 18 stickers. Take a look back at your year.',
      progress: '142 workouts, 27 personal bests, 18 stickers.',
    });
    expect(recapSummary(little(), 'kg')).toEqual({
      offer: '3 workouts and 1,020 kg lifted. Take a look back at your year.',
      progress: '3 workouts and 1,020 kg lifted.',
    });
    expect(recapSummary({ ...little(), workouts: 1, liftedKg: 0 }, 'kg').progress).toBe('1 workout.');
  });
});

describe('recapShareCard', () => {
  it('a full year: stickers pill, four numbers, favourite, first two stickers; never a name, body numbers or dates', () => {
    const c = recapShareCard(full(), 'kg');
    expect(c).toEqual({
      title: 'My 2026',
      pill: '18 stickers',
      cells: [
        { value: '142', label: 'workouts' },
        { value: '184,320 kg', label: 'lifted' },
        { value: '11 weeks', label: 'longest streak' },
        { value: '27', label: 'personal bests' },
      ],
      favourite: { name: 'Barbell Squat', times: 61 },
      footer: null,
      stickerKeys: ['quokka', 'moose'],
    });
    expect(JSON.stringify(c)).not.toMatch(/September|November|2026-/);
  });
  it('little data: workouts and lifted only, and a wish for next year', () => {
    expect(recapShareCard(little(), 'lb')).toEqual({
      title: 'My 2026',
      pill: '3 workouts',
      cells: [
        { value: '3', label: 'workouts' },
        { value: '2,249 lb', label: 'lifted' },
      ],
      favourite: null,
      footer: 'Here’s to more in 2027.',
      stickerKeys: [],
    });
  });
});

describe('parseYearRecap', () => {
  it('reads back a saved recap and refuses anything else', async () => {
    const { parseYearRecap } = await import('../../src/progress/year-recap');
    expect(parseYearRecap(JSON.parse(JSON.stringify(full())))).toEqual(full());
    expect(parseYearRecap(null)).toBeNull();
    expect(parseYearRecap({ ...full(), workouts: 0 })).toBeNull();
    expect(parseYearRecap({ ...full(), months: [1, 2] })).toBeNull();
    expect(parseYearRecap({ year: 2026 })).toBeNull();
  });
});
