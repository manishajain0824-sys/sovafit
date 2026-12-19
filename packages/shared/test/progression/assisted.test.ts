import { describe, expect, it } from 'vitest';
import { nextSuggestion, prescriptionOfLogExercise, prescriptionOfWorkoutExercise, type Prescription, type ProgressionSession } from '../../src/progression/progression';
import { toKg } from '../../src/units/units';

const sets = Array.from({ length: 3 }, () => ({ setType: 'normal' as const, repsMin: 8, repsMax: 10, weightKg: null }));
const plan = (extra: Partial<Prescription> = {}): Prescription => ({ trackingType: 'weight_reps', sets, ...extra });
const done = (reps: number, weightKg: number): ProgressionSession => ({
  sets: [0, 1, 2].map(() => ({ setType: 'normal' as const, completed: true, reps, weightKg })),
});
const missed = (weightKg: number) => done(5, weightKg);

describe('nextSuggestion: assisted lifts (B6)', () => {
  const help = toKg(40, 'lb');
  it('suggests nothing after hitting the top (it would add help)', () => {
    expect(nextSuggestion([done(10, help)], plan(), 'upper', 'lb')?.change).toBe('up'); // a plain lift still progresses
    expect(nextSuggestion([done(10, help)], plan({ exerciseName: 'Assisted Pull-Up' }), 'upper', 'lb')).toBeNull();
    expect(nextSuggestion([done(10, help)], plan({ loadStyle: 'assisted' }), 'upper', 'lb')).toBeNull();
  });

  it('suggests nothing after two misses (it would remove help)', () => {
    const history = [missed(help), missed(help)];
    expect(nextSuggestion(history, plan(), 'upper', 'lb')?.change).toBe('down');
    expect(nextSuggestion(history, plan({ exerciseName: 'Assisted Pull-Up' }), 'upper', 'lb')).toBeNull();
  });

  it('a load style wins over the name', () => {
    expect(nextSuggestion([done(10, help)], plan({ exerciseName: 'Assisted Pull-Up', loadStyle: 'weight' }), 'upper', 'lb')?.change).toBe('up');
  });

  it('the prescription helpers carry the exercise name', () => {
    const log = prescriptionOfLogExercise({ trackingType: 'weight_reps', weightPerSide: false, exerciseName: 'Assisted Pull-Up', sets: [] });
    expect(nextSuggestion([done(10, help)], { ...log, sets }, 'upper', 'lb')).toBeNull();
    const wk = prescriptionOfWorkoutExercise({ trackingType: 'weight_reps', weightPerSide: false, exerciseName: 'Assisted Pull-Up', sets: [] });
    expect(wk.exerciseName).toBe('Assisted Pull-Up');
  });
});
