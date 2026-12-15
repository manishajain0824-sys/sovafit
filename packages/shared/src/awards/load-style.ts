/**
 * How an exercise's logged weight reads (product owner, 2026-11-19):
 * - `weight`: the weight lifted (a barbell squat).
 * - `added`: weight added to the body (a weighted pull-up or dip): "+7.5 kg". Bodyweight alone is not logged as a
 *   counted lift, so only the added part is compared, and no 1-rep max is estimated (it would need the body weight).
 * - `assisted`: help from a machine or band (an assisted pull-up): "20 kg assist". LESS is better, so the best set
 *   is the one with the least help, and no 1-rep max is estimated.
 * Used by personal records (prs.ts) and the Strength screens (progress/heaviest.ts), so both read lifts the same way.
 */
export type LoadStyle = 'weight' | 'added' | 'assisted';

const ASSISTED = /\bassist(ed|ance)?\b/i;
const MACHINE = /\bmachine\b/i;
// A band on a pull-up or dip takes weight off (on a push-up it adds resistance, so push-ups are not listed).
const BAND = /\bband(ed|s)?\b/i;
const BAND_HELPS = /\b(pull|chin|muscle)[\s-]?ups?\b|\bdips?\b/i;
const BODYWEIGHT = /\b(pull|chin|push|muscle)[\s-]?ups?\b|\bdips?\b|\binverted rows?\b|\bbody ?weight\b|\bpistol squats?\b|\bnordic\b|\bhanging leg raises?\b|\bback extensions?\b/i;

/**
 * Built-in bodyweight moves the name rule doesn't catch that people load with a belt, vest, plate or dumbbell (library
 * audit 2 Dec 2026, ~/sovafit-ops/reviews/exercise-fields/final.json `added_load`, plus the owner's Glute Bridge,
 * Single Leg Glute Bridge, Sit-Up, Russian Twist and Decline Crunch): logged as "BW" with an optional "+ lb".
 * Exact names, lower case. Kept by name like the rule above. The award server reads this list once it is deployed;
 * a phone reads it only once it has this code (build 19 and older bundles: after the over-the-air update), so until
 * then such a phone still treats these moves as plain weight.
 */
const ADDED_LOAD_NAMES: ReadonlySet<string> = new Set([
  'decline crunch',
  'gironda sternum chins',
  'glute bridge',
  'glute ham raise',
  'knee/hip raise on parallel bars',
  'mixed grip chin',
  'russian twist',
  'side to side chins',
  'single leg glute bridge',
  'sit-up',
  'step-up with knee raise',
]);

/** The load style for an exercise from its name (logs keep no equipment). An unknown name is plain `weight`. */
export function loadStyleOf(name: string): LoadStyle {
  if (ASSISTED.test(name) || (BAND.test(name) && BAND_HELPS.test(name))) return 'assisted';
  if (ADDED_LOAD_NAMES.has(name.trim().toLowerCase())) return 'added';
  // A machine version (Dip Machine, Back Extension Machine) loads a stack, not the body.
  if (MACHINE.test(name)) return 'weight';
  if (BODYWEIGHT.test(name)) return 'added';
  return 'weight';
}

/** Sets with more reps than this give no estimated 1-rep max: the estimate stops meaning much past ~12 reps. */
export const E1RM_MAX_REPS = 12;
