import { describe, expect, it } from 'vitest';
import {
  swapConfirmShown,
  alternatesByWorkout,
  cardSwapState,
  withoutAlternates,
  exerciseCountLabel,
  hasSwapChoice,
  plannedSwapFromRow,
  programSwapChoices,
  swapButtonVisible,
  swapPickAction,
  swapSourceKey,
  type ProgramCopyRow,
} from './workout-swap-logic';

// Workout swap (head coach, 8 Dec 2026): the Swap button shows only when there is a choice, the coach's alternates for
// the day, and "From your program" when the coach's switch is on.

const TODAY = '2026-12-12';

describe('the Swap button', () => {
  it('shows with the switch on, or with at least one alternate for the day', () => {
    expect(hasSwapChoice(true, undefined)).toBe(true);
    expect(hasSwapChoice(false, [{}])).toBe(true);
    expect(hasSwapChoice(false, [])).toBe(false);
    expect(hasSwapChoice(false, undefined)).toBe(false);
  });

  it('still only for today’s open workout', () => {
    const base = { scheduledOn: TODAY, today: TODAY, status: null, swapped: false };
    expect(swapButtonVisible({ ...base, allowSwap: hasSwapChoice(false, [{}]) })).toBe(true);
    expect(swapButtonVisible({ ...base, allowSwap: hasSwapChoice(false, []) })).toBe(false);
    expect(swapButtonVisible({ ...base, allowSwap: hasSwapChoice(false, [{}]), swapped: true })).toBe(false);
  });
});

describe('the coach’s alternates', () => {
  it('groups swap_alternates rows by planned workout, in order, dropping junk', () => {
    expect(
      alternatesByWorkout([
        { workout_id: 'w1', alternate_id: 'z2', name: 'Zone 2 Cardio', exercise_count: 1, position: 0 },
        { workout_id: 'w1', alternate_id: 'db', name: 'Pull – Dumbbells only', exercise_count: 6, position: 1 },
        { workout_id: 'w2', alternate_id: 'x', name: 'Lower – Squat', exercise_count: null },
        { workout_id: 7 },
        null,
      ]),
    ).toEqual({
      w1: [
        { workoutId: 'w1', id: 'z2', name: 'Zone 2 Cardio', exerciseCount: 1 },
        { workoutId: 'w1', id: 'db', name: 'Pull – Dumbbells only', exerciseCount: 6 },
      ],
      w2: [{ workoutId: 'w2', id: 'x', name: 'Lower – Squat', exerciseCount: 0 }],
    });
    expect(alternatesByWorkout(null)).toEqual({});
  });

  it('is a stored swap of its own kind, read as a coach workout', () => {
    expect(plannedSwapFromRow({ workout_id: 'w1', source_kind: 'alternate', source_id: 'z2', name: 'Zone 2 Cardio' })).toEqual({
      workoutId: 'w1',
      sourceKind: 'alternate',
      sourceId: 'z2',
      name: 'Zone 2 Cardio',
    });
    expect(swapSourceKey({ sourceKind: 'alternate', sourceId: 'z2' })).toBe('coach:z2');
    expect(swapSourceKey({ sourceKind: 'past', sourceId: 'l1' })).toBe('past:l1');
    expect(swapPickAction('w1', { kind: 'alternate', id: 'z2' })).toBe('set');
  });

  it('counts exercises in words', () => {
    expect(exerciseCountLabel(1)).toBe('1 exercise');
    expect(exerciseCountLabel(6)).toBe('6 exercises');
  });
});

describe('the switch turned off after a swap', () => {
  const planned = { workoutId: 'w1', sourceKind: 'alternate' as const, sourceId: 'z2', name: 'Zone 2 Cardio' };
  it('an alternate swap still shows on today’s card (the server keeps it), and Swap stays for the coach’s picks', () => {
    expect(cardSwapState({ status: null, swapLog: null, planned, scheduledOn: TODAY, today: TODAY })).toBe('planned');
    expect(hasSwapChoice(false, [{}])).toBe(true);
  });
  it('a swap that needed the switch is gone on the next read, so the card is the planned workout again', () => {
    expect(cardSwapState({ status: null, swapLog: null, planned: null, scheduledOn: TODAY, today: TODAY })).toBe('own');
    expect(hasSwapChoice(false, [])).toBe(false);
  });
});

describe('From your program, without the coach’s picks', () => {
  it('drops the program workouts already listed as picks, so none shows twice', () => {
    const program = [
      { id: 'c1', name: 'Zone 2 Cardio', day: 4, exerciseCount: 1, sourceWorkoutId: 'z2' },
      { id: 'c2', name: 'VO2 Max Boost', day: 1, exerciseCount: 3, sourceWorkoutId: 'vo2' },
      { id: 'c3', name: 'Own', day: 2, exerciseCount: 1, sourceWorkoutId: null },
    ];
    expect(withoutAlternates(program, [{ id: 'z2' }]).map((p) => p.id)).toEqual(['c2', 'c3']);
  });
});

describe('From your program', () => {
  const row = (id: string, source: string | null, on: string, name = id, count = 5): ProgramCopyRow => ({
    id,
    name,
    source_workout_id: source,
    planned_on: on,
    scheduled_on: on,
    exercise_count: count,
  });
  // Program from Mon 7 Dec: Day 1 VO2, Day 3 Push, Day 5 Lower, Day 6 Pull (today, Sat 12 Dec), over two weeks.
  const rows = [
    row('vo2-w1', 'vo2', '2026-12-07', 'VO2 Max Boost', 3),
    row('push-w1', 'push', '2026-12-09', 'Upper A – Push', 8),
    row('lower-w1', 'lower', '2026-12-11', 'Lower – Squat', 8),
    row('pull-w1', 'pull', '2026-12-12', 'Upper B – Pull', 8),
    row('vo2-w2', 'vo2', '2026-12-14', 'VO2 Max Boost', 3),
    row('push-w2', 'push', '2026-12-16', 'Upper A – Push', 8),
    row('pull-w2', 'pull', '2026-12-19', 'Upper B – Pull', 8),
  ];

  it('lists each other program workout once, by program day, nearest copy first', () => {
    expect(programSwapChoices(rows, { id: 'pull-w1', sourceWorkoutId: 'pull' }, '2026-12-07', TODAY)).toEqual([
      { id: 'vo2-w2', name: 'VO2 Max Boost', day: 1, exerciseCount: 3, sourceWorkoutId: 'vo2' },
      { id: 'push-w2', name: 'Upper A – Push', day: 3, exerciseCount: 8, sourceWorkoutId: 'push' },
      { id: 'lower-w1', name: 'Lower – Squat', day: 5, exerciseCount: 8, sourceWorkoutId: 'lower' },
    ]);
  });

  it('leaves out the planned workout even without a program link, and copies with no date', () => {
    const odd = [row('own', null, '2026-12-12'), { ...row('nodate', 'x', ''), planned_on: null, scheduled_on: null }];
    expect(programSwapChoices(odd, { id: 'own', sourceWorkoutId: null }, '2026-12-07', TODAY)).toEqual([]);
  });
});

describe('the page’s button', () => {
  it('shows for the coach’s workouts under Your program too (a plan with no program): a tap only selects', () => {
    expect(swapConfirmShown({ swapping: true, picks: 0, program: 0, coachRows: 2 })).toBe(true);
  });
  it('shows for the picks and for From your program, as before', () => {
    expect(swapConfirmShown({ swapping: true, picks: 1, program: 0, coachRows: 0 })).toBe(true);
    expect(swapConfirmShown({ swapping: true, picks: 0, program: 3, coachRows: 0 })).toBe(true);
  });
  it('never when nothing is swapped, or nothing can be picked', () => {
    expect(swapConfirmShown({ swapping: false, picks: 1, program: 1, coachRows: 1 })).toBe(false);
    expect(swapConfirmShown({ swapping: true, picks: 0, program: 0, coachRows: 0 })).toBe(false);
  });
});
