import { describe, expect, it } from 'vitest';
import { flagHoldHint, type HoldFlag } from '../../src/progression/flag-hold';
import { CONTRAINDICATIONS, type ContraindicationRow } from '../../src/safety/contraindications';
import {
  CLIENT_HOLD_NOTE,
  heldHintForLogExercise,
  heldHintsForWorkout,
  nextSuggestion,
  prefillLastTime,
  progressionHistoryFromRows,
  suggestionForLogExercise,
  suggestionsForLog,
  suggestionsForWorkout,
  type Prescription,
  type ProgressionSession,
} from '../../src/progression/progression';
import type { LogExerciseDoc, WorkoutLogDoc } from '../../src/logs/schema';
import type { WorkoutDoc } from '../../src/workouts/schema';

const squat = { name: 'Barbell Squat', primaryMuscles: ['quadriceps'] };
const curl = { name: 'Barbell Curl', primaryMuscles: ['biceps'] };
const knee = { region: 'knee', side: 'L', type: 'pain', status: 'open', note: '' } as const;

describe('flag hold', () => {
  it.each([
    ['open knee pain, squat', squat, [knee], 'Weight held. Open Left knee pain: check this exercise with Vera'],
    ['open knee injury, squat', squat, [{ ...knee, type: 'injury' as const }], 'Weight held. Open Left knee injury: check this exercise with Vera'],
    ['open knee pain, curl', curl, [knee], null],
    ['resolved', squat, [{ ...knee, status: 'resolved' as const }], null],
    ['limitation', squat, [{ ...knee, type: 'limitation' as const }], null],
    ['General flag', squat, [{ ...knee, region: null }], null],
    ['no flags, unknown exercise', { name: 'Something New' }, [], null],
    ['unknown exercise', { name: 'Something New' }, [knee], 'Weight held. Open Left knee pain and this exercise is not checked: check it with Vera'],
  ])('%s', (_, exercise, flags, hint) => {
    expect(flagHoldHint(exercise, flags, 'Vera')).toBe(hint);
  });

  /** Changes one table row for the length of a check. */
  const withRow = (id: string, change: Partial<ContraindicationRow>, check: () => void) => {
    const row = CONTRAINDICATIONS.find((r) => r.id === id)!;
    const before = { ...row };
    Object.assign(row, change);
    try {
      check();
    } finally {
      Object.assign(row, before);
    }
  };
  const calfRaise = { name: 'Standing Calf Raises', primaryMuscles: ['calves'] };
  const ankle = { ...knee, region: 'ankle' } as const;
  const held = 'Weight held. Open Left ankle pain: check this exercise with Vera';

  it('holds on a "watch" row and on an "avoid" row', () => {
    expect(flagHoldHint(calfRaise, [ankle], 'Vera')).toBe(held);
    withRow('ankle', { level: 'avoid' }, () => expect(flagHoldHint(calfRaise, [ankle], 'Vera')).toBe(held));
  });

  it('holds as "not checked" when only an unsigned row matches', () => {
    withRow('ankle', { signedOff: false }, () =>
      expect(flagHoldHint(calfRaise, [ankle], 'Vera')).toBe('Weight held. Open Left ankle pain and this exercise is not checked: check it with Vera'),
    );
  });

  const session = (reps: number, kg: number): ProgressionSession => ({ sets: [{ setType: 'normal', completed: true, reps, weightKg: kg }] });
  const plan: Prescription = { trackingType: 'weight_reps', sets: [{ setType: 'normal', repsMin: 8, repsMax: 10, weightKg: null }] };

  it('turns an "up" into a hold, and leaves a "down" alone', () => {
    const up = [session(10, 60)];
    expect(nextSuggestion(up, plan, 'lower', 'kg')).toMatchObject({ change: 'up' });
    expect(nextSuggestion(up, plan, 'lower', 'kg', true)).toBeNull();
    expect(nextSuggestion([session(6, 60), session(6, 60)], plan, 'lower', 'kg', true)).toMatchObject({ change: 'down' });
  });
});

describe('the hold reaches every suggestion path', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const rows = [1, 2].map(() => ({ exercise_id: id, session: 1, set_type: 'normal', completed: true, actual_reps: 10, actual_weight_kg: 60, primary_muscles: ['quadriceps'] }));
  const set = { setType: 'normal' as const, target: { repsMin: 8, repsMax: 10, weightKg: null } };
  const logEx = { id: 'x', exerciseId: id, exerciseName: 'Barbell Squat', trackingType: 'weight_reps' as const, weightPerSide: false, sets: [set] } as unknown as LogExerciseDoc;
  const workout = { blocks: [{ exercises: [{ ...logEx, sets: [{ setType: 'normal', targetRepsMin: 8, targetRepsMax: 10, targetWeightKg: null }] }] }] } as unknown as WorkoutDoc;
  const lastTime = [{ setType: 'normal' as const, actualReps: 10, actualWeightKg: 60, actualDurationS: null, actualDistanceM: null }];
  const flagged = progressionHistoryFromRows(rows, [knee]);
  const clear = progressionHistoryFromRows(rows, []);

  it('suggests an increase with no flag and says nothing', () => {
    expect(suggestionForLogExercise(logEx, clear, 'kg')?.change).toBe('up');
    expect(heldHintForLogExercise(logEx, clear, 'kg', 'Vera')).toBeNull();
    expect(heldHintsForWorkout(workout, clear, 'kg', 'Vera')).toEqual({});
  });

  it('holds the log suggestion, the pre-fill and the workout views with an open flag', () => {
    expect(suggestionForLogExercise(logEx, flagged, 'kg')).toBeNull();
    expect(suggestionsForLog({ blocks: [{ exercises: [logEx] }] } as unknown as WorkoutLogDoc, flagged, 'kg')).toEqual({});
    expect(prefillLastTime(logEx, lastTime, flagged, 'kg')).toBe(lastTime);
    expect(suggestionsForWorkout(workout, flagged, 'kg')).toEqual({});
    const hint = 'Weight held. Open Left knee pain: check this exercise with Vera';
    expect(heldHintForLogExercise(logEx, flagged, 'kg', 'Vera')).toBe(hint);
    expect(heldHintsForWorkout(workout, flagged, 'kg', 'Vera')).toEqual({ x: hint });
  });

  it('holds an exercise the rules do not know', () => {
    const odd = { ...logEx, exerciseName: 'Something New' };
    const unknown = progressionHistoryFromRows(rows.map((r) => ({ ...r, primary_muscles: [] })), [knee]);
    expect(suggestionForLogExercise(odd, unknown, 'kg')).toBeNull();
  });

  it('keeps client wording free of coach and medical words', () => {
    expect(CLIENT_HOLD_NOTE).not.toMatch(/safe|treat|swap/i);
  });
});

describe('flagHoldHint: a body part from a newer catalogue', () => {
  const unknown: HoldFlag = { region: null, unknownRegion: true, side: 'both', type: 'pain', status: 'open', note: '' };
  const curl = { name: 'Barbell Curl', primaryMuscles: ['biceps'] };
  it('holds every lift, and not once resolved or for a limitation', () => {
    expect(flagHoldHint(curl, [unknown], 'Vera')).toContain('does not know');
    expect(flagHoldHint(curl, [{ ...unknown, status: 'resolved' }], 'Vera')).toBeNull();
    expect(flagHoldHint(curl, [{ ...unknown, type: 'limitation' }], 'Vera')).toBeNull();
    expect(flagHoldHint(curl, [{ ...unknown, unknownRegion: false }], 'Vera')).toBeNull();
  });
});
