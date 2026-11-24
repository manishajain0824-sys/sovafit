// What a planned weight means, from the exercise's equipment (PO decision WB4, 2026-11-23). Pure.
//
// Dumbbell and kettlebell exercises are always per dumbbell ("8 lb each"); everything else (barbell, machine, cable…)
// is the total weight. There is no choice in the builder. On save the builder stores workout_exercises.weight_per_side
// = true for per-dumbbell exercises and false otherwise, so client builds that read it ("lb / side") stay meaningful.
import type { WorkoutDoc } from './schema';

const PER_DUMBBELL = /\b(dumbbells?|kettlebells?)\b/i;

/**
 * True for a dumbbell or kettlebell exercise (its equipment names one, any case, custom exercises' text included):
 * its weight is per dumbbell, "8 lb each".
 */
export function weightIsEach(equipment: string | null | undefined): boolean {
  return typeof equipment === 'string' && PER_DUMBBELL.test(equipment);
}

/**
 * The doc with each exercise's Weight per side set from its equipment (true for dumbbells and kettlebells). An
 * exercise whose equipment the reader didn't load (undefined) keeps what it has. Same doc when nothing changes.
 */
export function withWeightBasis(doc: WorkoutDoc): WorkoutDoc {
  let changed = false;
  const blocks = doc.blocks.map((b) => {
    let blockChanged = false;
    const exercises = b.exercises.map((e) => {
      if (e.equipment === undefined) return e;
      const want = weightIsEach(e.equipment);
      if ((e.weightPerSide === true) === want) return e;
      blockChanged = true;
      return { ...e, weightPerSide: want };
    });
    if (!blockChanged) return b;
    changed = true;
    return { ...b, exercises };
  });
  return changed ? { ...doc, blocks } : doc;
}
