// Cardio, machine level, weight and distance, and per-leg wording on the phone logger (classic rows and logger v2's
// Sets card). The rules themselves are shared (packages/shared workouts/cardio.ts); this checks what the rows show.
import { WorkoutDoc, startLogFromWorkout, updateActual, type LogExerciseDoc, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { parseActualInput } from './active-log-logic';
import { buildPage, buildSections, deleteChoices, dropButton, readTyped, setRows } from './log-flow-model';
import { setsCard } from './logger-v2-rows';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-12-02T10:00:00.000Z';
const set = (over: Record<string, unknown> = {}) => ({
  id: uuid(),
  setType: 'normal',
  targetRepsMin: null,
  targetRepsMax: null,
  targetWeightKg: null,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 0,
  note: null,
  ...over,
});

function logWith(name: string, trackingType: string, sets: unknown[], over: Record<string, unknown> = {}): WorkoutLogDoc {
  const doc = WorkoutDoc.parse({
    id: uuid(),
    name: 'Cardio',
    notes: null,
    blocks: [{ id: uuid(), kind: 'straight', exercises: [{ id: uuid(), exerciseId: uuid(), exerciseName: name, trackingType, note: null, sets, ...over }] }],
  });
  return startLogFromWorkout(doc, uuid, NOW);
}
const ex = (l: WorkoutLogDoc): LogExerciseDoc => l.blocks[0].exercises[0];

describe('a treadmill session', () => {
  const treadmill = () => logWith('Walking, Treadmill', 'cardio_incline', [set({ targetDurationS: 1800, targetDistanceM: 3000, targetInclinePct: 5 })]);

  it('shows TIME | DIST (KM) | INCLINE % with the plan pre-filled, as one session', () => {
    const [row] = setRows(ex(treadmill()), 'kg', []);
    expect(row.cells.map((c) => c.heading)).toEqual(['TIME', 'DIST (KM)', 'INCLINE %']);
    expect(row.cells.map((c) => c.placeholder)).toEqual(['30:00', '3', '5']);
    expect(row.name).toBe('Session');
    expect(row.canDrop).toBe(false);
  });

  it('shows the speed and pace from the pre-fill, then from what was typed', () => {
    const l = treadmill();
    expect(setRows(ex(l), 'kg', [])[0].speed?.text).toBe('6 km/h · 10:00 /km');
    const typed = updateActual(l, ex(l).sets[0].id, { actualDistanceM: 4000, actualDurationS: 1500 });
    expect(setRows(ex(typed), 'kg', [])[0].speed?.text).toBe('9.6 km/h · 6:15 /km');
    expect(setRows(ex(l), 'lb', [])[0].cells[1].heading).toBe('DIST (MI)');
  });

  it('has no speed until both time and distance are known', () => {
    const l = logWith('Walking, Treadmill', 'cardio_incline', [set({ targetDurationS: 1800 })]);
    expect(setRows(ex(l), 'kg', [])[0].speed).toBeNull();
  });

  it('offers "+ Add interval" and no drop set', () => {
    const l = treadmill();
    expect(dropButton(ex(l), 'kg', [])).toEqual({ kind: 'none' });
    const page = buildPage(l, buildSections(l)[0].pages[0], 'kg', {});
    expect(page.kind === 'straight' && page.exercise.words).toEqual({ heading: 'Session', add: '+ Add interval' });
    expect(page.kind === 'straight' && page.exercise.cardio).toBe(true);
  });

  it('reads typed incline 0-40 with one decimal', () => {
    expect(parseActualInput('2.5', 'incline')).toBe(2.5);
    expect(parseActualInput('41', 'incline')).toBeUndefined();
    expect(readTyped('incline', '7,5', 'kg', false)).toEqual({ kind: 'ok', patch: { actualInclinePct: 7.5 } });
    expect(readTyped('incline', '50', 'kg', false)).toEqual({ kind: 'invalid', message: 'Incline is 0 to 40' });
    expect(readTyped('duration', '3000', 'kg', false)).toEqual({ kind: 'ok', patch: { actualDurationS: 1800 } });
  });

  it('logger v2: a "Session" card with "Add interval" and a # column', () => {
    const card = setsCard(ex(treadmill()), 'kg', []);
    expect(card.title).toBe('Session');
    expect(card.addTitle).toBe('Add interval');
    expect(card.cardio).toBe(true);
    expect(card.headings).toEqual(['#', 'TIME', 'DIST (KM)', 'INCLINE %']);
    expect(card.rows[0].canDrop).toBe(false);
    expect(card.rows[0].speed?.text).toBe('6 km/h · 10:00 /km');
  });

  it('names the numbers with dots, not ×, when deleting an interval', () => {
    const l = logWith('Walking, Treadmill', 'cardio_incline', [set({ targetDurationS: 600, targetDistanceM: 1000 }), set({ targetDurationS: 60 })]);
    expect(deleteChoices(ex(l), 'kg', [])[0].title).toBe('Interval 1 of 2 · 10:00 · 1 km');
  });
});

describe('a bike with a level', () => {
  it('shows TIME | DIST | LEVEL and reads whole levels', () => {
    const l = logWith('Bicycling, Stationary', 'cardio_level', [set({ targetDurationS: 1200, targetLevel: 8 })]);
    const [row] = setRows(ex(l), 'kg', []);
    expect(row.cells.map((c) => c.heading)).toEqual(['TIME', 'DIST (KM)', 'LEVEL']);
    expect(row.cells[2].placeholder).toBe('8');
    expect(readTyped('level', '12', 'kg', false)).toEqual({ kind: 'ok', patch: { actualLevel: 12 } });
    expect(readTyped('level', '7.5', 'kg', false).kind).toBe('invalid');
  });
});

describe('weight and distance, and per leg', () => {
  it('a sled push logs weight and distance, with drops still possible', () => {
    const l = logWith('Sled Push', 'weight_distance', [set({ targetWeightKg: 40, targetDistanceM: 20 })]);
    const [row] = setRows(ex(l), 'kg', []);
    expect(row.cells.map((c) => c.heading)).toEqual(['KG', 'KM']);
    expect(row.speed).toBeNull();
    expect(setsCard(ex(l), 'kg', []).title).toBe('Sets');
  });

  it('a lunge reads REPS / LEG', () => {
    const l = logWith('Dumbbell Lunges', 'weight_reps', [set({ targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 20 })]);
    const lunge = { ...ex(l), perSide: 'leg' as const };
    expect(setRows(lunge, 'lb', [])[0].cells.map((c) => c.heading)).toEqual(['LB', 'REPS / LEG']);
  });
});
