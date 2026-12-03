import { describe, expect, it } from 'vitest';
import { WorkoutDoc, canSwapFromPast, emptyLog, swapLogEmpty, swapLogFromPast, type WorkoutLogDoc } from '@caltracker/shared';
import { startOrResume } from './active-log-logic';
import {
  coachPlanStart,
  allowSwapFrom,
  logUnplannedVisible,
  parseCachedAllowSwap,
  swapButtonVisible,
  swappedLine,
  swapsByWorkout,
  blankStart,
  pastStart,
  swapSheetCopy,
  swapSheetIntro,
  usableFrom,
  SWAP_UNDO_MS,
  SWAP_UNDO_SCREEN_READER_MS,
  cardSwapState,
  pickerExcludeId,
  plannedSwapFromRow,
  swapCardView,
  swapPickAction,
  undoTarget,
  undoWindowMs,
  type PlannedSwap,
} from './workout-swap-logic';

const TODAY = '2026-11-29';
const PLANNED = '11111111-1111-4111-8111-111111111111';
let n = 0;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-11-29T15:00:00.000Z';

describe('swapButtonVisible', () => {
  const open = { allowSwap: true, scheduledOn: TODAY, today: TODAY, status: null, swapped: false };

  it('shows for today\'s open planned workout when the coach allows swapping', () => {
    expect(swapButtonVisible(open)).toBe(true);
  });
  it('never shows when the switch is off', () => {
    expect(swapButtonVisible({ ...open, allowSwap: false })).toBe(false);
  });
  it('only for today: never a later or an earlier day', () => {
    expect(swapButtonVisible({ ...open, scheduledOn: '2026-11-30' })).toBe(false);
    expect(swapButtonVisible({ ...open, scheduledOn: '2026-11-28' })).toBe(false);
  });
  it('not once the workout is started or done', () => {
    expect(swapButtonVisible({ ...open, status: { kind: 'in_progress', logId: 'l' } })).toBe(false);
    expect(swapButtonVisible({ ...open, status: { kind: 'done', logId: 'l', durationS: 60 } })).toBe(false);
  });
  it('not once it has been swapped', () => {
    expect(swapButtonVisible({ ...open, swapped: true })).toBe(false);
  });
});

describe('logUnplannedVisible', () => {
  it('follows the switch: hidden when off, shown when on', () => {
    expect(logUnplannedVisible(false)).toBe(false);
    expect(logUnplannedVisible(true)).toBe(true);
  });
});

describe('allowSwapFrom / parseCachedAllowSwap', () => {
  it('is off without a row, and off unless it is exactly true', () => {
    expect(allowSwapFrom(null)).toBe(false);
    expect(allowSwapFrom({ allow_workout_swap: false })).toBe(false);
    expect(allowSwapFrom({ allow_workout_swap: 'yes' })).toBe(false);
    expect(allowSwapFrom({ allow_workout_swap: true })).toBe(true);
  });
  it('reads the saved copy, null when there is none', () => {
    expect(parseCachedAllowSwap('true')).toBe(true);
    expect(parseCachedAllowSwap('false')).toBe(false);
    expect(parseCachedAllowSwap(null)).toBeNull();
    expect(parseCachedAllowSwap('junk')).toBeNull();
  });
});

describe('swapsByWorkout', () => {
  const server = [{ id: 'log-1', name: 'Monday Upper', replacesWorkoutId: PLANNED, swapKind: 'past' as const, status: 'completed' as const }];

  it('maps a server swap log to the planned workout it replaced', () => {
    expect(swapsByWorkout(server, null)).toEqual({ [PLANNED]: { logId: 'log-1', name: 'Monday Upper', kind: 'past', status: 'completed' } });
  });

  it('the phone\'s own swap in progress counts at once', () => {
    const local = swapLogEmpty('Hotel gym', PLANNED, makeId, NOW);
    expect(swapsByWorkout([], local)[PLANNED]).toMatchObject({ logId: local.id, name: 'Hotel gym', kind: 'own', status: 'in_progress' });
  });

  it('a finished swap still waiting to upload counts', () => {
    const pending: WorkoutLogDoc = { ...swapLogEmpty('Hotel gym', PLANNED, makeId, NOW), status: 'completed', finishedAt: NOW };
    expect(swapsByWorkout([], null, [pending])[PLANNED]?.status).toBe('completed');
  });

  it('a swap discarded on the phone gives the planned workout back', () => {
    const local: WorkoutLogDoc = { ...swapLogEmpty('Monday Upper', PLANNED, makeId, NOW), id: 'log-1', status: 'discarded' };
    expect(swapsByWorkout(server, local)).toEqual({});
  });

  it('an ordinary unplanned workout is not a swap', () => {
    expect(swapsByWorkout([], emptyLog('Run', makeId, NOW))).toEqual({});
  });
});

describe('words', () => {
  it('says what was done instead', () => {
    expect(swappedLine({ logId: 'l', name: 'Monday Upper', kind: 'past', status: 'completed' })).toBe('Swapped for Monday Upper');
    expect(swappedLine({ logId: 'l', name: 'Hotel gym', kind: 'own', status: 'in_progress' })).toBe('You built your own: Hotel gym');
    expect(swapSheetIntro('Corrective A')).toBe('Pick a workout to do instead of Corrective A. It starts when you tap Start, and your coach can see the swap.');
    expect(swapSheetCopy('Corrective A').intro).toBe('Pick a workout to do instead of Corrective A. It starts when you tap Start, and your coach can see the swap.');
    expect(swapSheetCopy(null).intro).toBe('Start one from your coach or repeat one you did. Your coach can see what you did.');
  });
});

describe('usableFrom: only exercises the save accepts', () => {
  const WS = 'ws-now';
  const usable = usableFrom(
    [
      { id: 'builtin', workspace_id: null },
      { id: 'mine', workspace_id: WS },
      { id: 'old-coach', workspace_id: 'ws-before' },
    ],
    WS,
  );
  it('built-ins and the current workspace\'s own, never an earlier coach\'s or a deleted one', () => {
    expect(['builtin', 'mine', 'old-coach', 'deleted'].map(usable)).toEqual([true, true, false, false]);
  });

  it('a past workout naming a deleted exercise starts without it', () => {
    const X = '00000000-0000-4000-8000-0000000000aa';
    const GONE = '00000000-0000-4000-8000-0000000000bb';
    const set = (done: boolean) => ({
      id: makeId(),
      setType: 'normal' as const,
      target: { repsMin: 8, repsMax: 8, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: 90 },
      actualReps: done ? 8 : null,
      actualWeightKg: done ? 40 : null,
      actualDurationS: null,
      actualDistanceM: null,
      completedAt: done ? NOW : null,
    });
    const ex = (exerciseId: string) => ({
      id: makeId(), exerciseId, exerciseName: 'E', trackingType: 'weight_reps' as const, plannedWorkoutExerciseId: null,
      swappedFromExerciseId: null, note: null, sets: [set(true)], substituteId: null, substituteOptions: [],
    });
    const past: WorkoutLogDoc = {
      ...emptyLog('Monday Upper', makeId, NOW), status: 'completed', finishedAt: NOW,
      blocks: [X, GONE].map((id) => ({ id: makeId(), sectionId: null, pickedExerciseId: null, kind: 'straight' as const, exercises: [ex(id)] })),
    };
    const canUse = usableFrom([{ id: X, workspace_id: null }], WS);
    expect(canSwapFromPast(past, canUse)).toBe(true);
    const log = swapLogFromPast(past, PLANNED, makeId, NOW, canUse);
    expect(log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))).toEqual([X]);
    expect(canSwapFromPast(past, usableFrom([], WS))).toBe(false);
  });
});

describe('rest day: "Log a workout anyway" offers the swap choices without swapping', () => {
  const X = '00000000-0000-4000-8000-0000000000cc';
  const past: WorkoutLogDoc = {
    ...emptyLog('Monday Upper', makeId, NOW), status: 'completed', finishedAt: NOW,
    blocks: [{
      id: makeId(), sectionId: null, pickedExerciseId: null, kind: 'straight',
      exercises: [{
        id: makeId(), exerciseId: X, exerciseName: 'E', trackingType: 'weight_reps', plannedWorkoutExerciseId: null,
        swappedFromExerciseId: null, note: null, substituteId: null, substituteOptions: [],
        sets: [{
          id: makeId(), setType: 'normal',
          target: { repsMin: 8, repsMax: 8, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: 90 },
          actualReps: 8, actualWeightKg: 40, actualDurationS: null, actualDistanceM: null, completedAt: NOW,
        }],
      }],
    }],
  };

  it('shows the button (and so the sheet) only when the coach allows swapping, as before', () => {
    expect(logUnplannedVisible(true)).toBe(true);
    expect(logUnplannedVisible(false)).toBe(false);
  });

  it('the sheet is "Log a workout", with no "stays on today as Swapped" line', () => {
    const copy = swapSheetCopy(null);
    expect(copy.title).toBe('Log a workout');
    expect(copy.intro).not.toMatch(/Swapped|stays on today/);
  });

  it('a past workout started on a rest day carries no replaced workout, so nothing shows as Swapped', () => {
    const log = swapLogFromPast(past, null, makeId, NOW);
    expect(swapsByWorkout([], log)).toEqual({});
  });

  it('a swap on a planned day is unchanged: its title, its line and the replaced workout', () => {
    expect(swapSheetCopy('Lower A')).toEqual({ title: 'Swap today’s workout', intro: swapSheetIntro('Lower A'), back: 'Back to swap choices' });
    const log = swapLogFromPast(past, PLANNED, makeId, NOW);
    expect(log.swap).toEqual({ replacesWorkoutId: PLANNED, kind: 'past' });
    expect(swapsByWorkout([], log)[PLANNED]).toMatchObject({ logId: log.id, kind: 'past' });
  });

  it('starting from the sheet: Build my own and Do a past workout replace nothing on a rest day', () => {
    const blank = blankStart('Hotel gym', null);
    expect(blank.variant).toBe('empty');
    const own = startOrResume(null, blank.source, makeId, NOW);
    expect(own).toMatchObject({ name: 'Hotel gym', workoutId: null, blocks: [] });
    expect(own.swap).toBeUndefined();

    const repeat = pastStart(past, null, () => true);
    expect(repeat.variant).toBe('repeat_past');
    const again = startOrResume(null, repeat.source, makeId, NOW);
    expect(again.name).toBe('Monday Upper');
    expect(again.swap).toBeUndefined();
  });

  it('starting from the sheet on a planned day records the swap, as before', () => {
    const blank = blankStart('Hotel gym', PLANNED);
    expect(blank.variant).toBe('swap_own');
    expect(startOrResume(null, blank.source, makeId, NOW).swap).toEqual({ replacesWorkoutId: PLANNED, kind: 'own' });

    const swap = pastStart(past, PLANNED, () => true);
    expect(swap.variant).toBe('swap_past');
    expect(startOrResume(null, swap.source, makeId, NOW).swap).toEqual({ replacesWorkoutId: PLANNED, kind: 'past' });
  });
});

describe('coachPlanStart (From your coach)', () => {
  const plan = WorkoutDoc.parse({
    id: makeId(),
    name: 'Full Body A',
    notes: null,
    blocks: [{ id: makeId(), kind: 'straight', exercises: [{ id: makeId(), exerciseId: makeId(), exerciseName: 'Squat', trackingType: 'weight_reps', note: null, sets: [{ id: makeId(), setType: 'normal', targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 60, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 90, note: null }] }] }],
  });

  it('starts the plan as written as an extra workout, its day untouched', () => {
    const start = coachPlanStart(plan, null);
    expect(start.variant).toBe('coach_plan');
    const log = startOrResume(null, start.source, makeId, NOW);
    expect(log).toMatchObject({ workoutId: null, name: 'Full Body A' });
    expect(log.swap).toBeUndefined();
    expect(log.blocks[0].exercises[0]).toMatchObject({ exerciseId: plan.blocks[0].exercises[0].exerciseId, plannedWorkoutExerciseId: plan.blocks[0].exercises[0].id });
  });

  it('swaps today’s planned workout as a past workout', () => {
    const start = coachPlanStart(plan, PLANNED);
    expect(start.variant).toBe('swap_coach_plan');
    expect(startOrResume(null, start.source, makeId, NOW).swap).toEqual({ replacesWorkoutId: PLANNED, kind: 'past' });
  });
});

describe('swap without starting: a planned swap', () => {
  const COACH_SRC = '22222222-2222-4222-8222-222222222222';
  const PAST_SRC = '33333333-3333-4333-8333-333333333333';
  const swapA: PlannedSwap = { workoutId: PLANNED, sourceKind: 'coach', sourceId: COACH_SRC, name: 'Upper A' };
  const swapB: PlannedSwap = { workoutId: PLANNED, sourceKind: 'past', sourceId: PAST_SRC, name: 'Monday Upper' };
  const swapLog = { logId: 'log-1', name: 'Monday Upper', kind: 'past' as const, status: 'in_progress' as const };

  describe('undoWindowMs', () => {
    it('is 1.4 s, or 14 s with a screen reader on', () => {
      expect(SWAP_UNDO_MS).toBe(1400);
      expect(SWAP_UNDO_SCREEN_READER_MS).toBe(14000);
      expect(undoWindowMs(false)).toBe(1400);
      expect(undoWindowMs(true)).toBe(14000);
    });
  });

  describe('cardSwapState', () => {
    const base = { status: null, swapLog: null, planned: swapA, scheduledOn: TODAY, today: TODAY };
    it('the planned workout\'s own log wins', () => {
      expect(cardSwapState({ ...base, status: { kind: 'in_progress', logId: 'l' }, swapLog })).toBe('own');
      expect(cardSwapState({ ...base, status: { kind: 'done', logId: 'l', durationS: 60 } })).toBe('own');
    });
    it('a swap log wins over the planned swap', () => {
      expect(cardSwapState({ ...base, swapLog })).toBe('swap-log');
    });
    it('the planned swap shows only on today', () => {
      expect(cardSwapState(base)).toBe('planned');
      expect(cardSwapState({ ...base, scheduledOn: '2026-11-28' })).toBe('own');
      expect(cardSwapState({ ...base, scheduledOn: '2026-11-30' })).toBe('own');
    });
    it('nothing chosen: the planned workout', () => {
      expect(cardSwapState({ ...base, planned: null })).toBe('own');
    });
  });

  describe('undoTarget', () => {
    it('the first swap undoes to nothing (clear)', () => {
      expect(undoTarget(null)).toEqual({ kind: 'clear' });
    });
    it('A → B → C: undo gives B back', () => {
      expect(undoTarget(swapB)).toEqual({ kind: 'set', swap: swapB });
    });
  });

  describe('swapPickAction', () => {
    it('picking the planned workout itself goes back to it (clear)', () => {
      expect(swapPickAction(PLANNED, { kind: 'coach', id: PLANNED })).toBe('clear');
    });
    it('any other pick is stored', () => {
      expect(swapPickAction(PLANNED, { kind: 'coach', id: COACH_SRC })).toBe('set');
      expect(swapPickAction(PLANNED, { kind: 'past', id: PLANNED })).toBe('set');
    });
  });

  describe('pickerExcludeId', () => {
    it('nothing pending: hides the planned workout', () => {
      expect(pickerExcludeId(PLANNED, null)).toBe(PLANNED);
    });
    it('pending: hides the chosen coach workout, so the original shows to go back to', () => {
      expect(pickerExcludeId(PLANNED, swapA)).toBe(COACH_SRC);
      expect(pickerExcludeId(PLANNED, swapB)).toBeNull();
    });
  });

  describe('plannedSwapFromRow', () => {
    const row = { workout_id: PLANNED, workspace_id: 'ws', client_id: 'me', source_kind: 'coach', source_id: COACH_SRC, name: 'Upper A', created_at: NOW, updated_at: NOW };
    it('reads a row', () => {
      expect(plannedSwapFromRow(row)).toEqual(swapA);
      expect(plannedSwapFromRow({ ...row, source_kind: 'past', source_id: PAST_SRC, name: 'Monday Upper' })).toEqual(swapB);
    });
    it('junk is null', () => {
      expect(plannedSwapFromRow(null)).toBeNull();
      expect(plannedSwapFromRow('x')).toBeNull();
      expect(plannedSwapFromRow({ ...row, source_kind: 'own' })).toBeNull();
      expect(plannedSwapFromRow({ ...row, workout_id: 5 })).toBeNull();
      expect(plannedSwapFromRow({ ...row, source_id: null })).toBeNull();
      expect(plannedSwapFromRow({ ...row, name: undefined })).toBeNull();
    });
  });

  describe('swapCardView', () => {
    it('a coach workout: its plan totals and exercises', () => {
      const SQUAT = '00000000-0000-4000-8000-0000000000ff';
      const plan = WorkoutDoc.parse({
        id: COACH_SRC,
        name: 'Upper A',
        notes: null,
        blocks: [{ id: makeId(), kind: 'straight', exercises: [{ id: makeId(), exerciseId: SQUAT, exerciseName: 'Squat', trackingType: 'weight_reps', note: null, sets: [1, 2, 3].map(() => ({ id: makeId(), setType: 'normal', targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 60, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 90, note: null })) }] }],
      });
      expect(swapCardView(swapA, { kind: 'coach', doc: plan })).toEqual({ name: 'Upper A', exercises: 1, sets: { min: 3, max: 3 }, exerciseIds: [SQUAT] });
    });

    it('a past workout: what can still be done (an unusable exercise is dropped)', () => {
      const KEEP = '00000000-0000-4000-8000-0000000000dd';
      const GONE = '00000000-0000-4000-8000-0000000000ee';
      const set = () => ({
        id: makeId(), setType: 'normal' as const,
        target: { repsMin: 8, repsMax: 8, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: 90 },
        actualReps: 8, actualWeightKg: 40, actualDurationS: null, actualDistanceM: null, completedAt: NOW,
      });
      const ex = (exerciseId: string, sets: number) => ({
        id: makeId(), exerciseId, exerciseName: 'E', trackingType: 'weight_reps' as const, plannedWorkoutExerciseId: null,
        swappedFromExerciseId: null, note: null, sets: Array.from({ length: sets }, set), substituteId: null, substituteOptions: [],
      });
      const log: WorkoutLogDoc = {
        ...emptyLog('Monday Upper', makeId, NOW), status: 'completed', finishedAt: NOW,
        blocks: [
          { id: makeId(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [ex(KEEP, 2)] },
          { id: makeId(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [ex(GONE, 4)] },
        ],
      };
      expect(swapCardView(swapB, { kind: 'past', log, usable: (id) => id === KEEP })).toEqual({
        name: 'Monday Upper', exercises: 1, sets: { min: 2, max: 2 }, exerciseIds: [KEEP],
      });
    });

    it('no source (not read yet, or gone): the name only', () => {
      expect(swapCardView(swapA, null)).toEqual({ name: 'Upper A', exercises: null, sets: null, exerciseIds: [] });
    });
  });
});
