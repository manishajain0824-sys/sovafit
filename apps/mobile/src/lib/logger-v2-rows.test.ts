import { WorkoutDoc, completeSet, startLogFromWorkout, swapLogExercise, toKg, uncompleteSet, updateActual, type LogExerciseDoc, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { headingSize } from './heading-size';
import { BW_PLACEHOLDER, setsCard } from './logger-v2-rows';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const set = (setType: 'normal' | 'warmup' | 'drop' = 'normal', weight: number | null = 60) => ({
  id: uuid(),
  setType,
  targetRepsMin: 8,
  targetRepsMax: 10,
  targetWeightKg: weight,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 90,
  note: null,
});

function logWith(name: string, trackingType: string, sets: unknown[], over: Record<string, unknown> = {}): WorkoutLogDoc {
  const doc = WorkoutDoc.parse({
    id: uuid(),
    name: 'Upper',
    notes: null,
    blocks: [{ id: uuid(), kind: 'straight', exercises: [{ id: uuid(), exerciseId: uuid(), exerciseName: name, trackingType, note: null, sets, ...over }] }],
  });
  return startLogFromWorkout(doc, uuid, '2026-11-30T10:00:00.000Z');
}
const ex = (l: WorkoutLogDoc): LogExerciseDoc => l.blocks[0].exercises[0];

describe('setsCard', () => {
  it('a loaded lift: SET · LB · REPS, no Last time column, a drop tagged ↓', () => {
    const l = logWith('Bench Press', 'weight_reps', [set(), set(), set('drop', 40)]);
    const card = setsCard(ex(l), 'lb', []);
    expect(card.headings).toEqual(['SET', 'LB', 'REPS']);
    expect(card.rows.map((r) => r.tag)).toEqual(['1', '2', '↓']);
    expect(card.rows.every((r) => r.last === null)).toBe(true);
    expect(card.bodyweight).toBe(false);
    expect(card.pills).toEqual([]);
  });
  it('each side: the pill says it, the headings stay short', () => {
    const l = logWith('Split Squat', 'weight_reps', [set(), set()], { eachSide: true });
    const card = setsCard(ex(l), 'lb', []);
    expect(card.headings).toEqual(['SET', 'LB', 'REPS']);
    expect(card.pills).toEqual(['Each side']);
  });
  it('weight per hand: its own pill, before Each side; the flag decides, not the name', () => {
    const one = setsCard(ex(logWith('Dumbbell Bench Press', 'weight_reps', [set()], { weightPerSide: true })), 'lb', []);
    expect(one.pills).toEqual(['Weight per hand']);
    const both = setsCard(ex(logWith('Dumbbell Split Squat', 'weight_reps', [set()], { weightPerSide: true, eachSide: true })), 'lb', []);
    expect(both.pills).toEqual(['Weight per hand', 'Each side']);
    expect(setsCard(ex(logWith('Dumbbell Curl', 'weight_reps', [set()])), 'lb', []).pills).toEqual([]);
  });
  it('a reps-only exercise carrying the flag: no Weight per hand pill, its added weight reads once (item 2)', () => {
    const card = setsCard(ex(logWith('Plyo Kettlebell Pushups', 'reps', [set('normal', null)], { weightPerSide: true })), 'lb', []);
    expect(card.pills).toEqual([]);
    expect(card.headings).toEqual(['SET', '+LB', 'REPS']);
  });
  it('the first open set is the one outlined', () => {
    const l = logWith('Bench Press', 'weight_reps', [set(), set()]);
    const card = setsCard(ex(l), 'lb', []);
    expect(card.rows.map((r) => r.current)).toEqual([true, false]);
  });
  it('a reps-only exercise gets the optional +LB box before REPS, faint BW', () => {
    const l = logWith('Hanging Leg Raise', 'reps', [set('normal', null), set('normal', null)]);
    const card = setsCard(ex(l), 'lb', []);
    expect(card.bodyweight).toBe(true);
    expect(card.headings).toEqual(['SET', '+LB', 'REPS']);
    expect(card.rows[0].cells[0]).toMatchObject({ field: 'weight', value: '', placeholder: BW_PLACEHOLDER, prefix: '+' });
  });
  it('added weight shows as its number (the + is drawn beside it); 0 reads as BW', () => {
    let l = logWith('Push-Up', 'reps', [set('normal', null), set('normal', null)]);
    l = updateActual(l, ex(l).sets[0].id, { actualWeightKg: toKg(25, 'lb') });
    l = updateActual(l, ex(l).sets[1].id, { actualWeightKg: 0 });
    const cells = setsCard(ex(l), 'lb', []).rows.map((r) => r.cells[0].value);
    expect(cells).toEqual(['25', '']);
  });
  it('a weighted pull-up keeps its weight box, relabelled +LB with BW for its word hint', () => {
    const l = logWith('Weighted Pull-up', 'weight_reps', [set('normal', null)]);
    const card = setsCard(ex(l), 'kg', []);
    expect(card.headings).toEqual(['SET', '+KG', 'REPS']);
    expect(card.rows[0].cells[0]).toMatchObject({ placeholder: BW_PLACEHOLDER, prefix: '+' });
  });
  it('bodyweight rows offer Add drop set only once a set has added weight', () => {
    let l = logWith('Dips', 'reps', [set('normal', null), set('normal', null)]);
    expect(setsCard(ex(l), 'lb', []).rows.map((r) => r.canDrop)).toEqual([false, false]);
    l = updateActual(l, ex(l).sets[0].id, { actualWeightKg: toKg(25, 'lb'), actualReps: 8 });
    expect(setsCard(ex(l), 'lb', []).rows.map((r) => r.canDrop)).toEqual([true, true]);
  });
  it('the +LB box pre-fills like a weight: carried forward from an earlier set, else last time', () => {
    let l = logWith('Push-Up', 'reps', [set('normal', null), set('normal', null)]);
    const last = [{ setType: 'normal' as const, actualReps: 10, actualWeightKg: toKg(20, 'lb'), actualDurationS: null, actualDistanceM: null }];
    expect(setsCard(ex(l), 'lb', last).rows.map((r) => r.cells[0].placeholder)).toEqual(['20', '20']);
    l = updateActual(l, ex(l).sets[0].id, { actualWeightKg: toKg(25, 'lb') });
    const card = setsCard(ex(l), 'lb', []);
    expect(card.rows[1].cells[0].placeholder).toBe('25');
    expect(card.rows[1].values.weightKg).toBeCloseTo(toKg(25, 'lb'));
  });
  it('a timed exercise: TIME, no drops', () => {
    const l = logWith('Plank', 'time', [{ ...set('normal', null), targetRepsMin: null, targetRepsMax: null, targetDurationS: 60 }]);
    const card = setsCard(ex(l), 'lb', []);
    expect(card.headings).toEqual(['SET', 'TIME']);
    expect(card.rows[0].canDrop).toBe(false);
  });
  it('a superset step outlines its round’s rows, not the first open one', () => {
    const l = logWith('Bench Press', 'weight_reps', [set(), set(), set()]);
    const ids = ex(l).sets.map((x) => x.id);
    const card = setsCard(ex(l), 'lb', [], [], [ids[1]]);
    expect(card.rows.map((r) => r.current)).toEqual([false, true, false]);
    expect(setsCard(ex(l), 'lb', []).rows.map((r) => r.current)).toEqual([true, false, false]);
  });
  it('a round with a drop set outlines one row at a time: the first one still open', () => {
    const l = logWith('Bench Press', 'weight_reps', [set(), set('drop'), set()]);
    const ids = ex(l).sets.map((x) => x.id);
    const round = [ids[0], ids[1]];
    expect(setsCard(ex(l), 'lb', [], [], round).rows.map((r) => r.current)).toEqual([true, false, false]);
    const ticked = { ...ex(l), sets: ex(l).sets.map((s, i) => (i === 0 ? { ...s, completedAt: '2026-12-26T10:00:00.000Z' } : s)) };
    expect(setsCard(ticked, 'lb', [], [], round).rows.map((r) => r.current)).toEqual([false, true, false]);
  });
});

describe('setsCard: an assisted exercise (the weight is help)', () => {
  const sets = () => [set('normal', 40), set('normal', 40), set('normal', 40)];
  const withMark = (l: WorkoutLogDoc, marks: Array<{ i: number; assisted?: boolean }>): LogExerciseDoc => {
    const e = ex(l);
    const done = marks.map((m) => ({ setId: e.sets[m.i].id, exerciseId: uuid(), completedAt: '2026-11-30T10:05:00.000Z', ...(m.assisted === undefined ? {} : { assisted: m.assisted }) }));
    const swappedFrom = { exerciseId: uuid(), exerciseName: 'Barbell Squat', trackingType: 'weight_reps', swappedFromExerciseId: null, substituteId: null, substituteOptions: [], done, sets: [] };
    return { ...e, sets: e.sets.map((x, i) => (marks.some((m) => m.i === i) ? { ...x, completedAt: '2026-11-30T10:05:00.000Z', actualWeightKg: toKg(132, 'lb') } : x)), swappedFrom } as unknown as LogExerciseDoc;
  };
  it('the weight heading says ASSIST: LB ASSIST / KG ASSIST; SET and REPS are untouched', () => {
    const l = logWith('Assisted Pull-Up', 'weight_reps', sets());
    expect(setsCard(ex(l), 'lb', []).headings).toEqual(['SET', 'LB ASSIST', 'REPS']);
    expect(setsCard(ex(l), 'kg', []).headings).toEqual(['SET', 'KG ASSIST', 'REPS']);
    expect(setsCard(ex(l), 'lb', []).assisted).toBe(true);
  });
  it('every other exercise keeps its headings and never says lifted or assist', () => {
    for (const name of ['Barbell Squat', 'Lat Pulldown', 'Dip Machine']) {
      const card = setsCard(withMark(logWith(name, 'weight_reps', sets()), [{ i: 0, assisted: false }]), 'lb', []);
      expect(card.headings).toEqual(['SET', 'LB', 'REPS']);
      expect(card.assisted).toBe(false);
      expect(card.rows.every((r) => r.lifted !== true && r.cells.every((c) => c.assist !== true))).toBe(true);
    }
    const bw = setsCard(ex(logWith('Weighted Pull-Up', 'weight_reps', sets())), 'lb', []);
    expect(bw.headings.join(' ')).not.toMatch(/ASSIST/);
  });
  it('"lifted" only on a set whose mark says it was ticked on a non-assisted exercise (never guessed from the number)', () => {
    const l = logWith('Assisted Pull-Up', 'weight_reps', sets());
    const card = setsCard(withMark(l, [{ i: 0, assisted: false }, { i: 1, assisted: true }]), 'lb', []);
    expect(card.rows.map((r) => r.lifted === true)).toEqual([true, false, false]);
    // A mark from before the kind was saved: no word.
    const old = setsCard(withMark(l, [{ i: 0 }]), 'lb', []);
    expect(old.rows.every((r) => r.lifted !== true)).toBe(true);
    // The number of a lifted set is 132 even though it is far above any plausible help: still only the mark decides.
    expect(card.rows[0].cells[0].value).toBe('132');
  });
  it('squat 132 ticked, swapped to Assisted Pull-Up, unticked and ticked again: it is help now, so no "lifted"', () => {
    let l = logWith('Barbell Squat', 'weight_reps', sets());
    const id = ex(l).sets[0].id;
    l = completeSet(updateActual(l, id, { actualWeightKg: toKg(132, 'lb'), actualReps: 8 }), id, '2026-11-30T10:05:00.000Z');
    l = swapLogExercise(l, ex(l).id, { id: uuid(), name: 'Assisted Pull-Up', trackingType: 'weight_reps', equipment: 'Machine' }, '2026-11-30T10:06:00.000Z');
    expect(setsCard(ex(l), 'lb', []).rows[0].lifted).toBe(true);
    l = completeSet(uncompleteSet(l, id, '2026-11-30T10:07:00.000Z'), id, '2026-11-30T10:08:00.000Z');
    const row = setsCard(ex(l), 'lb', []).rows[0];
    expect(row.done).toBe(true);
    expect(row.lifted).not.toBe(true);
    expect(row.cells[0].note).toBeUndefined();
  });
  it('the weight box is spoken as assist, a lifted one adds "lifted"', () => {
    const l = logWith('Assisted Pull-Up', 'weight_reps', sets());
    const card = setsCard(withMark(l, [{ i: 0, assisted: false }]), 'lb', []);
    expect(card.rows[0].cells[0]).toMatchObject({ assist: true, note: 'lifted' });
    expect(card.rows[0].cells[1].assist).toBeUndefined();
    expect(card.rows[1].cells[0].note).toBeUndefined();
  });
  it('a set ticked with help, then swapped back to a normal exercise: an empty box ("–"), no word', () => {
    const l = logWith('Barbell Squat', 'weight_reps', sets());
    const e = ex(l);
    const back = { ...e, sets: e.sets.map((x, i) => (i === 0 ? { ...x, completedAt: '2026-11-30T10:05:00.000Z', actualWeightKg: null } : x)) };
    const card = setsCard(back, 'lb', []);
    expect(card.rows[0].done).toBe(true);
    expect(card.rows[0].cells[0].value).toBe('');
    expect(card.rows[0].lifted).not.toBe(true);
    expect(card.headings).toEqual(['SET', 'LB', 'REPS']);
  });
});

describe('headingSize: SET, LB ASSIST and REPS share one size', () => {
  const widths = { set: 32, box: 100 };
  it('the base size while every heading fits (so nothing changes at normal text)', () => {
    expect(headingSize(['SET', 'LB ASSIST', 'REPS'], widths, 13, 1)).toBe(13);
  });
  it('one smaller size for all of them when the widest does not fit, never below 70% of the base', () => {
    const s = headingSize(['SET', 'KG ASSIST', 'REPS'], { set: 32, box: 70 }, 13, 1.3);
    expect(s).toBeLessThan(13);
    expect(s).toBeGreaterThanOrEqual(13 * 0.7);
    expect(headingSize(['SET', 'KG ASSIST', 'REPS'], { set: 32, box: 10 }, 13, 1.3)).toBeCloseTo(13 * 0.7, 5);
  });
  it('unknown width (first layout): the base size', () => {
    expect(headingSize(['SET', 'LB ASSIST', 'REPS'], { set: 0, box: 0 }, 13, 1)).toBe(13);
  });
});
