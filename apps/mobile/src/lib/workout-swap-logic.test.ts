import { describe, expect, it } from 'vitest';
import { WorkoutDoc, canSwapFromPast, emptyLog, swapLogEmpty, swapLogFromPast, type WorkoutLogDoc } from '@caltracker/shared';
import { startOrResume } from './active-log-logic';
import {
  addWorkoutPlace,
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
  swapPageFooter,
  pickFailure,
  pickedWorkoutGone,
  storePicks,
  swapTargetId,
  usableFrom,
  cardSwapState,
  pickerExcludeId,
  plannedSwapFromRow,
  swapCardView,
  swapPickAction,
  undoTarget,
  fromStoredSwapSource,
  nextStoredSwapSources,
  swapPreviewAction,
  chosenPreviewRoute,
  swapSourceKey,
  swappedStartStep,
  toStoredSwapSource,
  SWAP_SOURCE_CACHE_MAX,
  type PlannedSwap,
  type SwapSource,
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
    expect(swapSheetIntro('Corrective A')).toBe('Pick a workout to do instead of Corrective A. It starts when you tap Start workout.');
    expect(swapSheetCopy('Corrective A').intro).toBe('Pick a workout to do instead of Corrective A. It starts when you tap Start workout.');
    expect(swapSheetCopy(null).intro).toBe('Start one from your coach or repeat one you did. Your coach can see what you did.');
    // Switch off (#169: every non-internal client): a pick starts at once, so the line is the one from before #168.
    expect(swapSheetCopy('Corrective A', false).intro).toBe('Corrective A stays on today as “Swapped”, and your coach can see what you did instead.');
    expect(swapSheetCopy('Corrective A', false).intro).not.toMatch(/tap Start/);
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

describe('rest day: "+ Add a workout" offers the swap choices without swapping', () => {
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

describe('swap without starting: the chosen workout saved on the phone, Start and Preview', () => {
  const COACH_SRC = '22222222-2222-4222-8222-222222222222';
  const PAST_SRC = '33333333-3333-4333-8333-333333333333';
  const KEEP = '00000000-0000-4000-8000-0000000000dd';
  const GONE = '00000000-0000-4000-8000-0000000000ee';
  const swapA: PlannedSwap = { workoutId: PLANNED, sourceKind: 'coach', sourceId: COACH_SRC, name: 'Upper A' };
  const swapB: PlannedSwap = { workoutId: PLANNED, sourceKind: 'past', sourceId: PAST_SRC, name: 'Monday Upper' };
  const plan = WorkoutDoc.parse({
    id: COACH_SRC,
    name: 'Upper A',
    notes: null,
    blocks: [{ id: makeId(), kind: 'straight', exercises: [{ id: makeId(), exerciseId: KEEP, exerciseName: 'Squat', trackingType: 'weight_reps', note: null, sets: [{ id: makeId(), setType: 'normal', targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 60, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 90, note: null }] }] }],
  });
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
    ...emptyLog('Monday Upper', makeId, NOW), id: PAST_SRC, status: 'completed', finishedAt: NOW,
    blocks: [
      { id: makeId(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [ex(KEEP, 2)] },
      { id: makeId(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [ex(GONE, 4)] },
    ],
  };
  const coach: SwapSource = { kind: 'coach', doc: plan };
  const past: SwapSource = { kind: 'past', log, usable: (id) => id === KEEP };
  const roundTrip = (source: SwapSource) => fromStoredSwapSource(JSON.parse(JSON.stringify(toStoredSwapSource(source))));

  describe('swapSourceKey', () => {
    it('is the kind and the id, as the planned swap names them', () => {
      expect(swapSourceKey(swapA)).toBe(`coach:${COACH_SRC}`);
      expect(swapSourceKey(swapB)).toBe(`past:${PAST_SRC}`);
    });
  });

  describe('toStoredSwapSource / fromStoredSwapSource', () => {
    it('a coach workout comes back as it was', () => {
      expect(roundTrip(coach)).toEqual({ key: `coach:${COACH_SRC}`, source: coach });
    });
    it('a past workout keeps which exercises can still be logged (the card and Start match)', () => {
      const back = roundTrip(past);
      expect(back?.key).toBe(`past:${PAST_SRC}`);
      expect(back?.source.kind).toBe('past');
      if (back?.source.kind !== 'past') return;
      expect(back.source.log).toEqual(log);
      expect(back.source.usable(KEEP)).toBe(true);
      expect(back.source.usable(GONE)).toBe(false);
      expect(swapCardView(swapB, back.source)).toEqual(swapCardView(swapB, past));
    });
    it('junk is null', () => {
      expect(fromStoredSwapSource(null)).toBeNull();
      expect(fromStoredSwapSource({ key: 'x', kind: 'own' })).toBeNull();
      expect(fromStoredSwapSource({ key: `coach:${COACH_SRC}`, kind: 'coach', doc: { id: 'nope' } })).toBeNull();
      expect(fromStoredSwapSource({ ...toStoredSwapSource(past), usableIds: 'all' })).toBeNull();
      // The key must name the source it holds.
      expect(fromStoredSwapSource({ ...toStoredSwapSource(coach), key: `coach:${PAST_SRC}` })).toBeNull();
    });
  });

  describe('nextStoredSwapSources', () => {
    const a = { key: `coach:${COACH_SRC}`, source: coach };
    const b = { key: `past:${PAST_SRC}`, source: past };
    it('adds or replaces the one read, keeping only those of planned swaps', () => {
      const keep = new Set([a.key, b.key]);
      expect(nextStoredSwapSources([], a.key, coach, keep)).toEqual([a]);
      expect(nextStoredSwapSources([a, b], a.key, coach, keep)).toEqual([b, a]);
      expect(nextStoredSwapSources([a, { key: 'coach:old', source: coach }], b.key, past, keep)).toEqual([a, b]);
    });
    it('the one just read is kept even before the planned copy names it', () => {
      expect(nextStoredSwapSources([a], b.key, past, new Set())).toEqual([b]);
    });
    it('gone (null) removes it', () => {
      expect(nextStoredSwapSources([a, b], a.key, null, new Set([a.key, b.key]))).toEqual([b]);
    });
    it('keeps at most a few', () => {
      const many = Array.from({ length: SWAP_SOURCE_CACHE_MAX + 3 }, (_, i) => ({ key: `coach:${i}`, source: coach }));
      const out = nextStoredSwapSources(many, a.key, coach, new Set(many.map((m) => m.key)));
      expect(out).toHaveLength(SWAP_SOURCE_CACHE_MAX);
      expect(out.at(-1)).toEqual(a);
    });
  });

  describe('swappedStartStep (Start on a swapped card)', () => {
    it('read: starts it', () => {
      expect(swappedStartStep(coach)).toBe('start');
      expect(swappedStartStep(past)).toBe('start');
    });
    it('not read yet: reads it first instead of failing', () => {
      expect(swappedStartStep(undefined)).toBe('read');
    });
    it('gone: cannot start', () => {
      expect(swappedStartStep(null)).toBe('gone');
    });
  });

  describe('swapPreviewAction (Preview opened from a swapped card)', () => {
    const base = { ownStatus: null, swapLog: null, planned: swapA, sourceId: COACH_SRC };
    it('still chosen and not started: Start', () => {
      expect(swapPreviewAction(base)).toEqual({ kind: 'start' });
    });
    it('the swap log in progress: Continue it', () => {
      const swapLog = { logId: 'log-1', name: 'Upper A', kind: 'past' as const, status: 'in_progress' as const };
      expect(swapPreviewAction({ ...base, swapLog })).toEqual({ kind: 'continue', logId: 'log-1' });
      expect(swapPreviewAction({ ...base, planned: null, swapLog })).toEqual({ kind: 'continue', logId: 'log-1' });
    });
    it('the swap log done: View summary', () => {
      const swapLog = { logId: 'log-1', name: 'Upper A', kind: 'past' as const, status: 'completed' as const };
      expect(swapPreviewAction({ ...base, swapLog })).toEqual({ kind: 'summary', logId: 'log-1' });
    });
    it('the planned workout itself started or done wins', () => {
      expect(swapPreviewAction({ ...base, ownStatus: { kind: 'in_progress', logId: 'own' } })).toEqual({ kind: 'continue', logId: 'own' });
      expect(swapPreviewAction({ ...base, ownStatus: { kind: 'done', logId: 'own', durationS: 60 } })).toEqual({ kind: 'summary', logId: 'own' });
    });
    it('the swap gone, or now another workout: no Start (a plain preview)', () => {
      expect(swapPreviewAction({ ...base, planned: null })).toEqual({ kind: 'none' });
      expect(swapPreviewAction({ ...base, planned: swapB })).toEqual({ kind: 'none' });
      expect(swapPreviewAction({ ...base, planned: { ...swapA, sourceId: PAST_SRC } })).toEqual({ kind: 'none' });
    });
  });
});

describe('chosenPreviewRoute (a swapped card opens a preview, never the finished summary)', () => {
  it('opens a coach workout and a past log in the preview, as a swap of the planned workout', () => {
    expect(chosenPreviewRoute('p1', { sourceKind: 'coach', sourceId: 'c1' })).toEqual({ pathname: '/plan/[id]', params: { id: 'c1', swapFor: 'p1' } });
    expect(chosenPreviewRoute('p1', { sourceKind: 'past', sourceId: 'l1' })).toEqual({
      pathname: '/plan/[id]',
      params: { id: 'l1', swapFor: 'p1', source: 'past' },
    });
  });

  it('has no preview for an alternate (Start is on the card)', () => {
    expect(chosenPreviewRoute('p1', { sourceKind: 'alternate', sourceId: 'a1' })).toBeNull();
  });
});

describe('swapTargetId: the workout the Swap page swaps, after days were traded on it', () => {
  it('stays the one it opened for while that is on today', () => {
    expect(swapTargetId(['a', 'b'], 'b')).toBe('b');
  });
  it('becomes today’s new workout once that one moved away, and comes back with Undo', () => {
    expect(swapTargetId(['c', 'd'], 'b')).toBe('c');
    expect(swapTargetId(['b'], 'b')).toBe('b');
  });
  it('is none on a rest day', () => {
    expect(swapTargetId([], 'b')).toBeNull();
  });
});

describe('swapPageFooter: the Swap page’s bottom button and the line under it', () => {
  const rest = { day: null, workout: null, swaps: 0, daysOffered: true, withoutStart: true };
  const nothing = 'Nothing starts until you tap Start workout.';
  const coach = 'Your coach will see that you swapped.';
  it('asks for a day or a workout until something is picked', () => {
    expect(swapPageFooter(rest)).toEqual({ button: 'Pick a day or a workout', line: nothing, enabled: false, done: false });
  });
  it('keeps today’s words when no day can be picked', () => {
    expect(swapPageFooter({ ...rest, daysOffered: false })).toEqual({ button: 'Pick a workout above', line: coach, enabled: false, done: false });
  });
  it('names the picked day or workout, before and after a swap', () => {
    const day = { button: 'Swap with Fri', line: 'Zone 2 Cardio moves to Fri. Lower moves to today.' };
    for (const swaps of [0, 2]) {
      expect(swapPageFooter({ ...rest, swaps, day })).toEqual({ ...day, enabled: true, done: false });
      expect(swapPageFooter({ ...rest, swaps, workout: 'Push' })).toEqual({ button: 'Swap to Push', line: coach, enabled: true, done: false });
    }
  });
  it('is Done after a swap, with the same line, also when no day can be picked', () => {
    for (const daysOffered of [true, false]) {
      expect(swapPageFooter({ ...rest, swaps: 1, daysOffered })).toEqual({ button: 'Done', line: nothing, enabled: true, done: true });
    }
  });
  it('does not promise that nothing starts while a picked workout starts at once', () => {
    expect(swapPageFooter({ ...rest, withoutStart: false }).line).toBe(coach);
  });
});

describe('where the Workouts tab offers "+ Add a workout" (24 Dec 2026)', () => {
  const today = '2026-12-24';
  const place = (selected: string, rest: boolean, allowSwap = true) => addWorkoutPlace({ selected, today, rest, allowSwap });
  it("on today's rest day it is on the day's card, and only there", () => expect(place(today, true)).toBe('card'));
  it('on a workout day, or once something is logged today, it is the pill lower down', () => expect(place(today, false)).toBe('pill'));
  const coming = (p: { rest: boolean; onlyAdded?: boolean; canAdd?: boolean; allowSwap?: boolean }) =>
    addWorkoutPlace({ selected: '2026-12-27', today, allowSwap: true, canAdd: true, ...p });
  it('on a coming rest day it is on the card; more than 4 weeks ahead there is no button at all, as drawn', () => {
    expect(coming({ rest: true })).toBe('card');
    expect(coming({ rest: true, canAdd: false })).toBeNull();
    expect(coming({ rest: true, allowSwap: false })).toBeNull();
  });
  it('a coming day with only an added workout has neither; with a planned one the pill stays', () => {
    expect(coming({ rest: false, onlyAdded: true })).toBeNull();
    expect(coming({ rest: false })).toBe('pill');
    expect(addWorkoutPlace({ selected: today, today, rest: false, allowSwap: true, onlyAdded: true })).toBe('pill');
  });
  it('on a past rest day the card has no button and the pill stays', () => {
    expect(place('2026-12-22', true)).toBe('pill');
  });
  it('nowhere when the coach does not allow swapping', () => {
    expect(place(today, true, false)).toBeNull();
    expect(place(today, false, false)).toBeNull();
  });
});

describe('storing picks again', () => {
  const gone = Object.assign(new Error("set planned swap: That workout isn't yours to swap in"), { code: '42501' });
  const pick = (workoutId: string) => ({ workoutId, sourceKind: 'coach' as const, sourceId: `s-${workoutId}`, name: 'Core' });
  it('knows the server’s answer for a workout that is gone from any other failure', () => {
    expect(pickedWorkoutGone(gone)).toBe(true);
    expect(pickedWorkoutGone(Object.assign(new Error("set planned swap: That workout isn't yours to swap"), { code: '42501' }))).toBe(false);
    expect(pickedWorkoutGone(Object.assign(new Error("set planned swap: Your coach hasn't turned on swapping"), { code: '42501' }))).toBe(false);
    expect(pickedWorkoutGone(new Error('set planned swap: Network request failed'))).toBe(false);
    expect(pickedWorkoutGone(null)).toBe(false);
  });
  it('says a gone workout is gone, for a pick and its Undo; anything else is worth another try', () => {
    const lost = new Error('Network request failed');
    expect(pickFailure(gone, false)).toBe('That workout isn’t available any more.');
    expect(pickFailure(gone, true)).toBe('That workout isn’t available any more.');
    expect(pickFailure(lost, false)).toBe('Couldn’t swap. Check your connection and try again.');
    expect(pickFailure(lost, true)).toBe('Couldn’t undo. Check your connection and try again.');
  });
  it('stores the others when one fails, and tells of a failure worth another try first', async () => {
    const lost = new Error('Network request failed');
    const stored: string[] = [];
    const store = (s: { workoutId: string }) => {
      if (s.workoutId === 'a') return Promise.reject(gone);
      if (s.workoutId === 'b') return Promise.reject(lost);
      stored.push(s.workoutId);
      return Promise.resolve();
    };
    await expect(storePicks([pick('a'), pick('b'), pick('c')], store)).rejects.toBe(lost);
    expect(stored).toEqual(['c']);
    await expect(storePicks([pick('a'), pick('c')], store)).rejects.toBe(gone);
    await expect(storePicks([pick('c')], store)).resolves.toBeUndefined();
  });
});
