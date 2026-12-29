import { toKg, type LogBlockDoc, type LogExerciseDoc, type LogSetDoc, type TrackingType, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { compareWithLastSession, strengthSeriesAll, zeroHelpAll } from '@caltracker/shared';
import { exerciseRowsFromTallies } from '../../src/workouts/summary-view';
import { buildSummaryView, compareCard, summaryTone } from '../../src/workouts/summary-view';

let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;
const LB = { weight: 'lb', distance: 'mi' } as const;

const TARGET = {
  repsMin: null,
  repsMax: null,
  weightKg: null,
  durationS: null,
  distanceM: null,
  inclinePct: null,
  level: null,
  toFailure: false,
  restSeconds: null,
};

/** lb / kg: the weight as typed, stored as the app stores it (toKg, 3 decimals). */
type SetSpec = { lb?: number; kg?: number; reps?: number; s?: number; m?: number; warmup?: boolean; open?: boolean };
type ExSpec = { id: string; name: string; type?: TrackingType; sets: SetSpec[] };

const set = (x: SetSpec): LogSetDoc => ({
  id: uuid(),
  setType: x.warmup ? 'warmup' : 'normal',
  target: TARGET,
  actualReps: x.reps ?? null,
  actualWeightKg: x.lb !== undefined ? toKg(x.lb, 'lb') : x.kg !== undefined ? toKg(x.kg, 'kg') : null,
  actualDurationS: x.s ?? null,
  actualDistanceM: x.m ?? null,
  actualInclinePct: null,
  actualLevel: null,
  completedAt: x.open ? null : '2026-12-01T10:00:00.000Z',
});

const ex = (x: ExSpec): LogExerciseDoc => ({
  id: uuid(),
  exerciseId: x.id,
  exerciseName: x.name,
  trackingType: x.type ?? 'weight_reps',
  plannedWorkoutExerciseId: null,
  swappedFromExerciseId: null,
  note: null,
  sets: x.sets.map(set),
  substituteId: null,
  substituteOptions: [],
});

const straight = (e: ExSpec): LogBlockDoc => ({ id: uuid(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [ex(e)] });

const log = (finishedAt: string, exercises: ExSpec[]): WorkoutLogDoc => ({
  id: uuid(),
  workoutId: 'wwwwwwww-0000-4000-8000-000000000001',
  name: 'Full Body Strong',
  status: 'completed',
  startedAt: finishedAt,
  finishedAt,
  lastActivityAt: finishedAt,
  autoFinished: false,
  revision: 1,
  notes: null,
  sections: [],
  blocks: exercises.map(straight),
});

const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BENCH = id(1);
const SQUAT = id(2);
const ROW = id(3);
const DEAD = id(4);
const PUSH = id(5);
const PLANK = id(6);
const RUN = id(7);
const BAND = id(8);

const times = (n: number, s: SetSpec): SetSpec[] => Array.from({ length: n }, () => s);
const LAST = '2026-12-01T10:00:00.000Z';
const NOW = '2026-12-08T10:00:00.000Z';

// The mockup's Full Body Strong: 13,400 lb last time, 14,220 lb this time, 6 of 8 exercises up.
const lastSession = log(LAST, [
  { id: BENCH, name: 'Bench Press', sets: times(3, { lb: 185, reps: 8 }) }, // 4,440
  { id: SQUAT, name: 'Back Squat', sets: times(4, { lb: 225, reps: 5 }) }, // 4,500
  { id: ROW, name: 'Barbell Row', sets: times(3, { lb: 135, reps: 10 }) }, // 4,050
  { id: DEAD, name: 'Deadlift', sets: [{ lb: 205, reps: 2 }] }, // 410
  { id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 15 }, { reps: 12 }] },
  { id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] },
  { id: RUN, name: 'Treadmill Run', type: 'cardio', sets: [{ m: 2000, s: 720 }] },
  { id: BAND, name: 'Band Pull-Apart', type: 'reps', sets: [{ reps: 15 }] },
]);
const thisSession = log(NOW, [
  { id: BENCH, name: 'Bench Press', sets: [{ lb: 95, reps: 10, open: true }, ...times(3, { lb: 190, reps: 8 })] }, // 4,560
  { id: SQUAT, name: 'Back Squat', sets: times(4, { lb: 225, reps: 5 }) }, // 4,500
  { id: ROW, name: 'Barbell Row', sets: times(3, { lb: 135, reps: 11 }) }, // 4,455
  { id: DEAD, name: 'Deadlift', sets: [{ lb: 235, reps: 3 }] }, // 705
  { id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 18 }, { reps: 14 }] },
  { id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] },
  { id: RUN, name: 'Treadmill Run', type: 'cardio', sets: [{ m: 2500, s: 900 }] },
  { id: BAND, name: 'Band Pull-Apart', type: 'reps', sets: [{ reps: 20 }] },
]);

const buildCompare = (l: WorkoutLogDoc, p: WorkoutLogDoc) => compareWithLastSession(l, p, LB);
const view = (l: WorkoutLogDoc, earlier: WorkoutLogDoc[] | null) => buildSummaryView(l, earlier, LB);

describe('summary view: Stronger session (the mockup numbers)', () => {
  const v = view(thisSession, [lastSession]);
  it('headline, ring and sentence', () => {
    expect(v.hero?.headline).toBe('Stronger session');
    expect(v.hero?.ringText).toBe('6/8');
    expect(v.hero?.ringFraction).toBeCloseTo(0.75);
    expect(v.hero?.sentence).toBe('You improved 6 of 8 exercises and increased total volume by 6%.');
  });
  it('stats strip: volume and the change since last time', () => {
    expect(v.stats).toEqual({ label: 'Total volume', value: '14,220 lb', changeText: '+6%', changeTone: 'up' });
  });
  it('compare card: left value, two bars, pill; last time is shorter', () => {
    expect(v.compare?.title).toBe('Total load');
    expect(v.compare?.valueText).toBe('14,220 lb');
    expect(v.compare?.percentText).toBe('+6%');
    const [last, now] = v.compare!.bars;
    expect([last.label, last.valueText, last.stub]).toEqual(['Last time', '13,400 lb', false]);
    expect([now.label, now.valueText, now.height]).toEqual(['This time', '14,220 lb', 80]);
    expect(last.height).toBe(Math.round((80 * 13400) / 14220));
    expect(v.compare?.firstTimeNote).toBeNull();
  });
  it('rows: Last detail and a pill per exercise, Heaviest yet only with a record', () => {
    expect(v.rows).toHaveLength(8);
    const bench = v.rows.find((r) => r.name === 'Bench Press')!;
    expect(bench.detail).toBe('Last 185 lb × 8');
    expect(bench.status).toBe('up');
    expect(bench.pill).toMatch(/^\+/);
    expect(bench.fill).toBe(1);
    const same = v.rows.find((r) => r.name === 'Back Squat')!;
    expect([same.status, same.pill]).toEqual(['same', 'Same']);
    expect(v.rows.every((r) => !r.heaviestYet)).toBe(true);
  });
});

describe('summary view: Steady session variants', () => {
  it('matched last time on most: Steady with the plain sentence', () => {
    const v = view(lastSession, [{ ...lastSession, id: uuid(), finishedAt: '2026-11-20T10:00:00.000Z', startedAt: '2026-11-20T10:00:00.000Z' }]);
    expect(v.hero?.headline).toBe('Steady session');
    expect(v.hero?.ringText).toBe('0/8');
    expect(v.hero?.sentence).toBe('You matched last time on most exercises. Steady work builds strength.');
    expect(v.stats?.changeText).toBe('Same');
    expect(v.stats?.changeTone).toBe('same');
    expect(v.compare?.percentText).toBeNull();
  });
  it('total volume down: Steady even when half the exercises went up, change shown as a drop', () => {
    const lighter = log(NOW, [
      { id: BENCH, name: 'Bench Press', sets: times(3, { lb: 190, reps: 8 }) },
      { id: SQUAT, name: 'Back Squat', sets: times(2, { lb: 225, reps: 5 }) },
    ]);
    const prev = log(LAST, [
      { id: BENCH, name: 'Bench Press', sets: times(3, { lb: 185, reps: 8 }) },
      { id: SQUAT, name: 'Back Squat', sets: times(4, { lb: 225, reps: 5 }) },
    ]);
    const v = view(lighter, [prev]);
    expect(summaryTone(buildCompare(lighter, prev))).toBe('steady');
    expect(v.hero?.headline).toBe('Steady session');
    expect(v.stats?.changeTone).toBe('down');
    expect(v.stats?.changeText.startsWith('−')).toBe(true);
    expect(v.compare?.percentText).toBeNull();
  });
});

describe('summary view: the big total for a first time', () => {
  it('first ever: the total weight lifted, as the main number', () => {
    const v = view(thisSession, []);
    expect(v.firstTotal).toEqual({ valueText: v.stats?.value, caption: 'total weight lifted' });
  });
  it('a workout measured in reps says total reps', () => {
    const reps = log(NOW, [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 18 }, { reps: 14 }] }]);
    expect(view(reps, []).firstTotal).toEqual({ valueText: '32 reps', caption: 'total reps' });
  });
  it('nothing with a past workout to compare', () => {
    expect(view(thisSession, [lastSession]).firstTotal).toBeNull();
  });
  it('nothing while the earlier workouts are unknown', () => {
    expect(view(thisSession, null).firstTotal).toBeNull();
  });
  it('nothing when there is no total to show', () => {
    const held = log(NOW, [{ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] }]);
    expect(view(held, []).firstTotal).toBeNull();
  });
});

describe('summary view: first time and unknown history', () => {
  it('first ever: Steady, no comparison words, a stub bar and the first-time note', () => {
    const v = view(thisSession, []);
    expect(v.hero?.headline).toBe('Steady session');
    expect(v.hero?.ringText).toBe('—');
    expect(v.hero?.ringFraction).toBe(0);
    expect(v.hero?.sentence).toBe('This is your first time doing this workout. Next time you’ll see how it compares.');
    expect(v.stats?.changeText).toBe('—');
    expect(v.compare?.bars[0]).toMatchObject({ valueText: '—', stub: true });
    expect(v.compare?.firstTimeNote).toBe('First time · next time you’ll see the change');
    expect(v.rows.every((r) => r.status === 'first' && r.pill === 'First time' && r.detail.startsWith('Best '))).toBe(true);
  });
  it('history not known yet: no hero, no pills, no stub claiming a first time', () => {
    const v = view(thisSession, null);
    expect(v.known).toBe(false);
    expect(v.hero).toBeNull();
    expect(v.rows.every((r) => r.pill === '' && r.detail.startsWith('Best '))).toBe(true);
    expect(v.compare?.firstTimeNote).toBeNull();
    expect(v.compare?.percentText).toBeNull();
  });
  it('a workout with only reps: Total reps card and label', () => {
    const reps = log(NOW, [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 15 }, { reps: 12 }] }]);
    const v = view(reps, []);
    expect(v.compare?.title).toBe('Total reps');
    expect(v.stats?.label).toBe('Total reps');
  });
  it('nothing measurable: no hero, stats or compare card', () => {
    const v = view(log(NOW, []), []);
    expect([v.hero, v.stats, v.compare, v.rows]).toEqual([null, null, null, []]);
  });
});

describe('compareCard bar sizes', () => {
  it('last time taller than this time keeps This time the shorter bar, at least 6 px', () => {
    const lighter = log(NOW, [{ id: BENCH, name: 'Bench Press', sets: times(1, { lb: 100, reps: 5 }) }]);
    const prev = log(LAST, [{ id: BENCH, name: 'Bench Press', sets: times(3, { lb: 200, reps: 8 }) }]);
    const c = compareCard(buildCompare(lighter, prev), true)!;
    expect(c.bars[0].height).toBe(80);
    expect(c.bars[1].height).toBeLessThan(80);
    expect(c.bars[1].height).toBeGreaterThanOrEqual(6);
  });
});

describe('summary view: exactly half improved', () => {
  it('half up with the total up: Stronger', () => {
    const prev = log(LAST, [
      { id: BENCH, name: 'Bench Press', sets: times(3, { lb: 185, reps: 8 }) },
      { id: SQUAT, name: 'Back Squat', sets: times(4, { lb: 225, reps: 5 }) },
    ]);
    const now = log(NOW, [
      { id: BENCH, name: 'Bench Press', sets: times(3, { lb: 190, reps: 8 }) },
      { id: SQUAT, name: 'Back Squat', sets: times(4, { lb: 225, reps: 5 }) },
    ]);
    const v = view(now, [prev]);
    expect(v.hero?.ringText).toBe('1/2');
    expect(v.hero?.headline).toBe('Stronger session');
    expect(v.stats?.changeTone).toBe('up');
  });
  it('half up with the total the same: still Stronger, no "increased" claim', () => {
    const prev = log(LAST, [
      { id: BENCH, name: 'Bench Press', sets: times(1, { lb: 100, reps: 10 }) },
      { id: SQUAT, name: 'Back Squat', sets: times(3, { lb: 100, reps: 10 }) },
    ]);
    const now = log(NOW, [
      { id: BENCH, name: 'Bench Press', sets: times(1, { lb: 200, reps: 10 }) },
      { id: SQUAT, name: 'Back Squat', sets: times(2, { lb: 100, reps: 10 }) },
    ]);
    const v = view(now, [prev]);
    expect(v.stats?.changeTone).toBe('same');
    expect(v.hero?.headline).toBe('Stronger session');
    expect(v.hero?.sentence).toBe('You improved 1 of 2 exercises.');
  });
});

describe('summary view: Steady wording follows the data', () => {
  it('did worse or all new: no "matched last time" claim', () => {
    const prev = log(LAST, [{ id: BENCH, name: 'Bench Press', sets: times(3, { lb: 200, reps: 8 }) }]);
    const worse = log(NOW, [{ id: BENCH, name: 'Bench Press', sets: times(3, { lb: 150, reps: 8 }) }]);
    expect(view(worse, [prev]).hero?.sentence).toBe('Steady work builds strength.');
    const fresh = log(NOW, [{ id: SQUAT, name: 'Back Squat', sets: times(3, { lb: 150, reps: 8 }) }]);
    expect(view(fresh, [prev]).hero?.sentence).toBe('Steady work builds strength.');
  });
});

describe('summary view: the "yet" tag of an assisted exercise says Least help yet', () => {
  const tally = (exerciseId: string, name: string) => ({ exerciseId, name, style: 'weight' as const, perSide: false, best: null, heaviestKg: null, bestReps: 0, bestSeconds: 0, meters: 0 });
  const compare = (names: Array<[string, string]>) =>
    ({
      improved: { count: 0, total: 0, text: '0/0' },
      total: null,
      hasPrevious: true,
      exercises: names.map(([exerciseId, name]) => ({ exerciseId, name, metric: 'load' as const, status: 'up' as const, text: '+5 lb', current: 2, previous: 1, heaviestYet: true })),
    }) as unknown as Parameters<typeof exerciseRowsFromTallies>[0];
  it('only the assisted row has the other words; every other exercise keeps "Heaviest yet" (no yetText)', () => {
    const names: Array<[string, string]> = [['a', 'Assisted Pull-Up'], ['b', 'Barbell Squat'], ['c', 'Weighted Pull-Up'], ['d', 'Lat Pulldown']];
    const rows = exerciseRowsFromTallies(compare(names), new Map(names.map(([id, n]) => [id, tally(id, n)])), new Map(), LB, true);
    expect(rows.map((r) => [r.name, r.heaviestYet, r.yetText])).toEqual([
      ['Assisted Pull-Up', true, 'Least help yet'],
      ['Barbell Squat', true, undefined],
      ['Weighted Pull-Up', true, undefined],
      ['Lat Pulldown', true, undefined],
    ]);
    expect(rows.slice(1).every((r) => !('yetText' in r))).toBe(true);
  });

  it('from the client’s real logs: only for the least help ever, never at the first-ever session', () => {
    const PULL = id(20);
    const pull = (at: string, lb: number) => log(at, [{ id: PULL, name: 'Assisted Pull-Up', sets: times(2, { lb, reps: 8 }) }]);
    const row = (now: WorkoutLogDoc, earlier: WorkoutLogDoc[]) => {
      const r = buildSummaryView(now, earlier, LB, { strengthHistory: strengthSeriesAll([...earlier, now], 'UTC'), zeroHelp: zeroHelpAll([...earlier, now]), timeZone: 'UTC' }).rows[0]!;
      return [r.heaviestYet, r.yetText];
    };
    const earlier = [pull(LAST, 50), pull('2026-11-24T10:00:00.000Z', 40)];
    expect(row(pull(NOW, 30), earlier)).toEqual([true, 'Least help yet']);
    expect(row(pull(NOW, 0), earlier)).toEqual([true, 'Least help yet']);
    expect(row(pull(NOW, 45), earlier)).toEqual([false, undefined]);
    expect(row(pull(NOW, 60), earlier)).toEqual([false, undefined]);
    expect(row(pull(NOW, 30), [])).toEqual([false, undefined]);
  });
});
