// What a planned weight means, from the exercise's equipment (PO decision WB4, 2026-11-23). Pure.
//
// Dumbbell and kettlebell exercises are always per dumbbell ("8 lb each"); everything else (barbell, machine, cable…)
// is the total weight. There is no choice in the builder. On save the builder stores workout_exercises.weight_per_side
// = true for per-dumbbell exercises and false otherwise, so client builds that read it ("lb / side") stay meaningful.
import type { WorkoutDoc } from './schema';

const PER_DUMBBELL = /\b(dumbbells?|kettlebells?)\b/i;

// Moves done with ONE implement (or one at a time): the entered weight is the whole load, never doubled and never
// "each". From the library names (Goblet Squat, One-Arm Kettlebell Swings, Kettlebell Halo, Bent-Arm Dumbbell
// Pullover, Kettlebell Turkish Get-Up, Kettlebell Windmill, Suitcase Carry, Single Dumbbell Raise, ...). A name
// that says "Double", "Two-Arm" or "Two-Dumbbell" is a pair again. One-LEGGED moves (single-leg RDL, split squat)
// still hold both dumbbells, so they are not here (MJ, 2026-12-19).
const ONE_IMPLEMENT =
  /\b(goblet|swings?|single(?![- ]leg)|one[- ]arm(ed)?|one[- ]hand(ed)?|pullovers?|turkish|get[- ]?ups?|windmills?|halos?|suitcase|sumo|around the worlds?|figure 8|pirate ships|pass between|plank pull[- ]?through)\b/i;
const PAIR = /\b(double|two[- ]arm|two[- ]dumbbells?|two kettlebells)\b/i;

/** True when the exercise name is a one-implement move (see ONE_IMPLEMENT). */
export function isOneImplement(name: string | null | undefined): boolean {
  return typeof name === 'string' && ONE_IMPLEMENT.test(name) && !PAIR.test(name);
}

/**
 * True for a dumbbell or kettlebell exercise (its equipment names one, any case, custom exercises' text included)
 * done with a pair: its weight is per dumbbell, "8 lb each". With the exercise name, one-implement moves (goblet,
 * swing, one-arm, pullover, Turkish get-up...) are false: one weight is the whole load.
 */
export function weightIsEach(equipment: string | null | undefined, name?: string | null): boolean {
  return typeof equipment === 'string' && PER_DUMBBELL.test(equipment) && !isOneImplement(name);
}

/**
 * Whether a logged exercise's weight reads "8 kg each" (not "/ side") on the coach site: its equipment says a pair
 * (`equipmentEach`, from weightIsEach), or it is a one-implement move logged per side before B5. That old log was
 * counted as a pair (setLiftedKg doubles it) and the phone reads it "each", so the coach site says the same.
 */
export function loggedWeightEach(equipmentEach: boolean, ex: { exerciseName: string; weightPerSide?: boolean | undefined }): boolean {
  return equipmentEach || (ex.weightPerSide === true && isOneImplement(ex.exerciseName));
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
      const want = weightIsEach(e.equipment, e.exerciseName);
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
