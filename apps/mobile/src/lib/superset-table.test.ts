import { WorkoutDoc, addLogExerciseToSuperset, completeSet, completeSetWith, startLogFromWorkout, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { buildPage, buildSections, type SupersetPageModel } from './log-flow-model';
import { columnLabels, labelFits, tickLine, supersetPagePlan, supersetTableLines, supersetTablePlan, SUPERSET_TABLE_ENABLED, tableColumns, tableNumberSize, TABLE_MAX_EXERCISES, TABLE_TAG, TABLE_TAG_SLOP } from './superset-table';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-11-30T10:00:00.000Z';
const LB = 0.45359237;

const set = (setType = 'normal', over: Record<string, unknown> = {}) => ({
  id: uuid(),
  setType,
  targetRepsMin: 10,
  targetRepsMax: 10,
  targetWeightKg: 40 * LB,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 60,
  note: null,
  ...over,
});
const exercise = (name: string, sets: unknown[], trackingType = 'weight_reps') => ({
  id: uuid(),
  exerciseId: uuid(),
  exerciseName: name,
  trackingType,
  note: null,
  sets,
});

/** "Thursday – Upper": one superset of made-up exercises. */
function supersetLog(exercises: unknown[]): WorkoutLogDoc {
  const doc = WorkoutDoc.parse({
    id: uuid(),
    name: 'Thursday – Upper',
    notes: null,
    sections: [],
    blocks: [{ id: uuid(), sectionId: null, kind: 'superset', exercises }],
  });
  return startLogFromWorkout(doc, uuid, NOW);
}

const pageOf = (log: WorkoutLogDoc): SupersetPageModel => {
  const m = buildPage(log, buildSections(log)[0].pages[0], 'lb', {});
  if (m.kind !== 'superset') throw new Error('not a superset');
  return m;
};

describe('supersetTableLines', () => {
  it('one line per round, a cell per exercise; an uneven superset leaves the shorter one empty', () => {
    const log = supersetLog([
      exercise('Incline Press', [set(), set(), set()]),
      exercise('Cable Row', [set(), set(), set()]),
      exercise('Plank', [set('normal', { targetWeightKg: null, targetRepsMin: null, targetRepsMax: null, targetDurationS: 45 }), set('normal', { targetWeightKg: null, targetRepsMin: null, targetRepsMax: null, targetDurationS: 45 })], 'time'),
    ]);
    const lines = supersetTableLines(pageOf(log));
    expect(lines.map((l) => [l.tag, l.name, l.cells.map((c) => c !== null)])).toEqual([
      ['1', 'Round 1', [true, true, true]],
      ['2', 'Round 2', [true, true, true]],
      ['3', 'Round 3', [true, true, false]],
    ]);
    expect(lines[0].current).toBe(true);
    expect(lines[1].faded).toBe(true);
  });

  it('warm-ups get W lines at the top of round 1 and drops ↓ lines under their round, filling only their exercise', () => {
    const log = supersetLog([
      exercise('Incline Press', [set('warmup'), set(), set('drop', { restSeconds: 0 }), set()]),
      exercise('Cable Row', [set(), set()]),
    ]);
    const lines = supersetTableLines(pageOf(log));
    expect(lines.map((l) => [l.key, l.tag, l.name, l.cells.map((c) => c?.tagKind ?? null)])).toEqual([
      ['1-warmup-0', 'W', 'Warm-up 1', ['warmup', null]],
      ['1-normal-0', '1', 'Round 1', ['normal', 'normal']],
      ['1-drop-0', '↓', 'Round 1 drop set', ['drop', null]],
      ['2-normal-0', '2', 'Round 2', ['normal', 'normal']],
    ]);
  });

  it('a line is done once every set on it is ticked; the outline moves to the next line', () => {
    let log = supersetLog([exercise('Incline Press', [set(), set()]), exercise('Cable Row', [set(), set()])]);
    log = completeSet(log, log.blocks[0].exercises[0].sets[0].id, NOW);
    let lines = supersetTableLines(pageOf(log));
    expect(lines[0].done).toBe(false);
    expect(lines[0].ticked).toBe(1);
    expect(lines[0].current).toBe(true);
    log = completeSet(log, log.blocks[0].exercises[1].sets[0].id, NOW);
    lines = supersetTableLines(pageOf(log));
    expect(lines[0].done).toBe(true);
    expect(lines[1].current).toBe(true);
  });

  it('the columns follow each exercise’s tracking type', () => {
    const log = supersetLog([
      exercise('Incline Press', [set()]),
      exercise('Push-up', [set('normal', { targetWeightKg: null })], 'reps'),
    ]);
    expect(tableColumns(pageOf(log))).toEqual([
      { fields: ['weight', 'reps'], headings: ['LB', 'REPS'] },
      { fields: ['reps'], headings: ['REPS'] },
    ]);
  });
});

describe('supersetPagePlan (owner: supersets always stack)', () => {
  const wr = { fields: ['weight', 'reps'] as const };

  it('the table is switched off: two or three exercises stack round by round, on a phone or an iPad', () => {
    expect(SUPERSET_TABLE_ENABLED).toBe(false);
    expect(supersetPagePlan([wr, wr], 343).kind).toBe('stacked');
    expect(supersetPagePlan([wr, wr, wr], 720).kind).toBe('stacked');
  });

  it('switched back on, it follows supersetTablePlan', () => {
    expect(supersetPagePlan([wr, wr], 370, 1, true).kind).toBe('table');
  });
});

describe('supersetTablePlan', () => {
  const wr = { fields: ['weight', 'reps'] as const };
  const reps = { fields: ['reps'] as const };
  // The sets column's width: iPhone SE (375 − 2 × 16), iPhone 17 (402 − 32), iPad upright (720).
  const SE = 343;
  const PHONE = 370;

  it('three weight × reps exercises fit an iPhone SE', () => {
    const plan = supersetTablePlan([wr, wr, wr], SE);
    expect(plan.kind).toBe('table');
    if (plan.kind !== 'table') return;
    // Weight columns get more room than reps; every column can show its planned number at 14 pt or more.
    expect(plan.widths[0][0]).toBeGreaterThan(plan.widths[0][1]);
    expect(Math.min(...plan.widths.flat())).toBeGreaterThanOrEqual(31);
    expect(plan.widths.flat().reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(SE);
  });

  it('four or more exercises stack round by round', () => {
    expect(TABLE_MAX_EXERCISES).toBe(3);
    expect(supersetTablePlan([reps, reps, reps, reps], 720).kind).toBe('stacked');
  });

  it('stacks when the columns would be too narrow to read (large text, or a narrow window)', () => {
    expect(supersetTablePlan([wr, wr, wr], PHONE, 1.6).kind).toBe('stacked');
    expect(supersetTablePlan([wr, wr, wr], 260).kind).toBe('stacked');
    expect(supersetTablePlan([wr, wr], PHONE, 1.3).kind).toBe('table');
  });

  it('a single exercise or one without columns is never a table', () => {
    expect(supersetTablePlan([wr], PHONE).kind).toBe('stacked');
    expect(supersetTablePlan([wr, { fields: [] }], PHONE).kind).toBe('stacked');
  });
});

describe('tableNumberSize', () => {
  it('the logging size when it fits, smaller for a long number in a narrow column, never under 12 pt', () => {
    expect(tableNumberSize('40', 60, 24)).toBe(24);
    expect(tableNumberSize('132.5', 42, 24)).toBe(12);
    expect(tableNumberSize('135', 46, 24)).toBe(22);
  });
});

describe('columnLabels', () => {
  it('shows the telling word, never the equipment cut short', () => {
    expect(columnLabels(['Cable Crossover', 'Kettlebell Upright Row', 'Dumbbell Bicep Curl'])).toEqual(['Crossover', 'Row', 'Curl']);
    expect(columnLabels(['Barbell Bench Press - Medium Grip', 'Plank'])).toEqual(['Press', 'Plank']);
  });
  it('leaves off a detail after a spaced dash or a bracket', () => {
    expect(columnLabels(['Lat Pulldown (Cable)', 'Bench Press – Wide Grip', 'Seated Row — Neutral'])).toEqual(['Pulldown', 'Press', 'Row']);
    expect(columnLabels(['Face Pull(Rope)', 'Plank'])).toEqual(['Pull', 'Plank']);
  });
  it('keeps a hyphen inside a name', () => {
    expect(columnLabels(['T-Bar Row', 'Chin-Up', 'EZ-Bar Curl'])).toEqual(['Row', 'Chin-Up', 'Curl']);
    expect(columnLabels(['Half-Kneeling Landmine Press', 'Push-Up'])).toEqual(['Press', 'Push-Up']);
    expect(columnLabels(['T-Bar Row - Wide Grip', 'Chin-Up (Assisted)'])).toEqual(['Row', 'Chin-Up']);
  });
  it('keeps two words when two exercises would read the same', () => {
    expect(columnLabels(['Dumbbell Bicep Curl', 'Hammer Curl', 'Plank'])).toEqual(['Bicep Curl', 'Hammer Curl', 'Plank']);
  });
  it('widens until the labels differ, else shows the full name', () => {
    expect(columnLabels(['Seated Cable Row', 'Standing Cable Row'])).toEqual(['Seated Cable Row', 'Standing Cable Row']);
    expect(columnLabels(['Seated Cable Row', 'Standing Cable Row', 'Plank'])).toEqual(['Seated Cable Row', 'Standing Cable Row', 'Plank']);
    expect(columnLabels(['Bench Press - Wide', 'Bench Press - Close'])).toEqual(['Bench Press - Wide', 'Bench Press - Close']);
  });
  it('a dash after a space starts the detail even with no space after it', () => {
    expect(columnLabels(['Dumbbell Tricep Extension -Pronated Grip', 'Plank'])).toEqual(['Extension', 'Plank']);
  });
});

describe('tickLine (the round ✓)', () => {
  const ctx = { last: {}, progression: { history: {}, units: 'lb' as const }, nowIso: NOW };
  const two = () => supersetLog([exercise('Incline Press', [set(), set()]), exercise('Cable Row', [set(), set()])]);
  const lineOf = (log: WorkoutLogDoc, r: number) =>
    log.blocks[0].exercises.map((e) => ({ logExerciseId: e.id, setId: e.sets[r].id }));
  const sets = (log: WorkoutLogDoc, r: number) => log.blocks[0].exercises.map((e) => e.sets[r]);

  it('ticks every open set of the round with the numbers its boxes show', () => {
    const base = two();
    const log = tickLine(base, lineOf(base, 0), false, ctx);
    const [a, b] = sets(log, 0);
    expect(a.completedAt).toBe(NOW);
    expect(b.completedAt).toBe(NOW);
    expect(a.actualReps).toBe(10);
    expect(Math.round(a.actualWeightKg! / LB)).toBe(40);
  });

  it('a part-ticked round: fills only the open set, never overwrites the one ticked meanwhile', () => {
    let log = two();
    const first = log.blocks[0].exercises[0];
    log = completeSetWith(log, first.sets[0].id, { reps: 6, weightKg: 30 * LB, durationS: null, distanceM: null }, '2026-11-30T09:00:00.000Z');
    log = tickLine(log, lineOf(log, 0), false, ctx);
    const [a, b] = sets(log, 0);
    expect(a.actualReps).toBe(6);
    expect(a.completedAt).toBe('2026-11-30T09:00:00.000Z');
    expect(b.completedAt).toBe(NOW);
  });

  it('unticks every set of a done round, keeping the numbers', () => {
    const base = two();
    let log = tickLine(base, lineOf(base, 0), false, ctx);
    log = tickLine(log, lineOf(log, 0), true, ctx);
    expect(sets(log, 0).map((s) => s.completedAt)).toEqual([null, null]);
    expect(sets(log, 0)[0].actualReps).toBe(10);
  });

  it('an exercise just added to the superset with no weight yet stays open (not ticked with reps alone)', () => {
    const base = two();
    const added = addLogExerciseToSuperset(base, { id: uuid(), name: 'Cable Fly', trackingType: 'weight_reps' }, base.blocks[0].id, uuid, NOW);
    const log = tickLine(added, lineOf(added, 0), false, ctx);
    expect(sets(log, 0).map((s) => s.completedAt !== null)).toEqual([true, true, false]);
  });

  it('"Skip <exercise> this round": the others are ticked, the skipped set stays open with no numbers', () => {
    const base = two();
    const skipped = new Set([base.blocks[0].exercises[1].sets[0].id]);
    const log = tickLine(base, lineOf(base, 0), false, ctx, skipped);
    const [a, b] = sets(log, 0);
    expect(a.completedAt).toBe(NOW);
    expect(b).toMatchObject({ completedAt: null, actualReps: null, actualWeightKg: null });
  });

  it('a skipped set stays skipped when the round\'s ✓ is tapped again', () => {
    const base = two();
    const skipped = new Set([base.blocks[0].exercises[1].sets[0].id]);
    let log = tickLine(base, lineOf(base, 0), false, ctx, skipped);
    log = tickLine(log, lineOf(log, 0), false, ctx, skipped);
    const [a, b] = sets(log, 0);
    expect(a.completedAt).toBe(NOW);
    expect(b).toMatchObject({ completedAt: null, actualReps: null, actualWeightKg: null });
    // Taken off the list (the person typed in it): the ✓ ticks it like any open set.
    log = tickLine(log, lineOf(log, 0), false, ctx, new Set());
    expect(sets(log, 0)[1].completedAt).toBe(NOW);
  });
});

describe('the round number (its menu)', () => {
  it('is at least 44 pt wide to tap', () => {
    expect(TABLE_TAG + TABLE_TAG_SLOP.left + TABLE_TAG_SLOP.right).toBeGreaterThanOrEqual(44);
  });
});

describe('labelFits', () => {
  it('a word that fits shows beside the dot; one that would be cut leaves the dot alone', () => {
    expect(labelFits('Row', 74)).toBe(true);
    expect(labelFits('Crossover', 74)).toBe(false);
    expect(labelFits('Crossover', 140)).toBe(true);
    expect(labelFits('Row', 50, 2)).toBe(false);
  });
});
