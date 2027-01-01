import { EXERCISE_OTHER_NAMES, normalizeSearchText, type ExerciseIndexRow } from '../exercises/search';
import type { ExerciseLibrary } from './workout-draft';

// From the name a coach wrote to an exercise in their library, by fixed lists only: the exact name, a listed other name
// (exercises/synonyms.ts), or the gym shorthand below. Never a guess, never the search's best hit, never the model's
// choice: a typo, a name with two meanings or no match at all goes back to the coach.

/** Short for a word, anywhere in a name. */
const WORDS: Readonly<Record<string, string>> = { db: 'dumbbell', dbs: 'dumbbell', bb: 'barbell', kb: 'kettlebell' };

/** Gym shorthand, each to the one exercise every coach means by it, by its exact library name. */
export const NOTES_SHORTHAND: Readonly<Record<string, string>> = {
  bench: 'Barbell Bench Press - Medium Grip',
  'barbell bench': 'Barbell Bench Press - Medium Grip',
  'flat bench': 'Barbell Bench Press - Medium Grip',
  'incline bench': 'Barbell Incline Bench Press - Medium Grip',
  'dumbbell bench': 'Dumbbell Bench Press',
  'dumbbell press': 'Dumbbell Bench Press',
  'incline dumbbell bench': 'Incline Dumbbell Press',
  'close grip bench': 'Close-Grip Barbell Bench Press',
  cgbp: 'Close-Grip Barbell Bench Press',
  squat: 'Barbell Squat',
  'barbell back squat': 'Barbell Squat',
  rdl: 'Romanian Deadlift',
  'barbell rdl': 'Romanian Deadlift',
  'romanian deadlifts': 'Romanian Deadlift',
  sldl: 'Stiff-Legged Barbell Deadlift',
  ohp: 'Standing Military Press',
  bss: 'Split Squat with Dumbbells',
  'hip thrust': 'Barbell Hip Thrust',
  laterals: 'Side Lateral Raise',
  'lat raise': 'Side Lateral Raise',
  'rope pressdown': 'Triceps Pushdown - Rope Attachment',
  'leg extension': 'Leg Extensions',
  'hammer curl': 'Hammer Curls',
  'chin up': 'Chin-Up',
  chinup: 'Chin-Up',
  pullup: 'Pullups',
  pushup: 'Pushups',
};

/** Names with more than one usual meaning: the coach picks. */
export const NOTES_SEVERAL: Readonly<Record<string, readonly string[]>> = {
  pulldown: ['Wide-Grip Lat Pulldown', 'Straight-Arm Pulldown'],
  row: ['Bent Over Barbell Row', 'One-Arm Dumbbell Row', 'Seated Cable Rows'],
  curl: ['Dumbbell Bicep Curl', 'Barbell Curl', 'Lying Leg Curls'],
  'shoulder press': ['Dumbbell Shoulder Press', 'Standing Military Press'],
  press: ['Barbell Bench Press - Medium Grip', 'Standing Military Press', 'Leg Press'],
  pushdown: ['Triceps Pushdown', 'Triceps Pushdown - Rope Attachment'],
  'tricep extension': ['Standing Dumbbell Triceps Extension', 'EZ-Bar Skullcrusher', 'Triceps Pushdown'],
  fly: ['Dumbbell Flyes', 'Cable Crossover', 'Butterfly'],
  shrug: ['Barbell Shrug', 'Dumbbell Shrug'],
  'hack squat': ['Hack Squat', 'Barbell Hack Squat'],
  'upright row': ['Upright Barbell Row', 'Standing Dumbbell Upright Row', 'Upright Cable Row'],
  'dumbbell rdl': ['Stiff-Legged Dumbbell Deadlift', 'Romanian Deadlift'],
};

/** One key per name: short words written out, and one or many alike ("Squats" is "Squat"). */
export function noteNameKey(name: string): string {
  return normalizeSearchText(name)
    .split(' ')
    .filter(Boolean)
    .map((w) => WORDS[w] ?? w)
    .map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w))
    .join(' ');
}

const LISTED = (() => {
  const map = new Map<string, Set<string>>();
  const add = (said: string, real: string) => {
    const key = noteNameKey(said);
    map.set(key, (map.get(key) ?? new Set()).add(real));
  };
  for (const [real, names] of Object.entries(EXERCISE_OTHER_NAMES)) for (const n of names) add(n, real);
  for (const [said, real] of Object.entries(NOTES_SHORTHAND)) add(said, real);
  return map;
})();
const SEVERAL = new Map(Object.entries(NOTES_SEVERAL).map(([said, real]) => [noteNameKey(said), real]));

export type NoteMatch = { kind: 'one'; row: ExerciseIndexRow; listed: boolean } | { kind: 'several'; rows: ExerciseIndexRow[] } | { kind: 'none'; rows: ExerciseIndexRow[] };

const NEAR_MAX = 3;
/** The exercise a written name means, or what the coach picks from. `listed`: not the library's own name. */
export function matchNoteName(name: string, lib: ExerciseLibrary): NoteMatch {
  const exact = lib.find(name);
  if ('row' in exact) return { kind: 'one', row: exact.row, listed: false };
  const key = noteNameKey(name);
  const rowsOf = (names: Iterable<string>) => [...names].flatMap((n) => { const hit = lib.find(n); return 'row' in hit ? [hit.row] : []; });
  // "Leg Extension" for "Leg Extensions": the same words, one or many.
  const near = lib.search(key, 8);
  const same = near.filter((r) => noteNameKey(r.name) === key);
  const found = new Map<string, ExerciseIndexRow>();
  for (const r of [...same, ...rowsOf(LISTED.get(key) ?? [])]) found.set(r.id, r);
  const several = SEVERAL.get(key);
  if (several) for (const r of rowsOf(several)) found.set(r.id, r);
  const rows = [...found.values()];
  if (rows.length === 1 && !several) return { kind: 'one', row: rows[0]!, listed: true };
  if (rows.length > 0) return { kind: 'several', rows };
  return { kind: 'none', rows: near.slice(0, NEAR_MAX) };
}

/** The listed other names an exercise goes by, for the search's small line ("Also called Side Plank"). */
export const noteOtherNames = (row: Pick<ExerciseIndexRow, 'name' | 'source'>): readonly string[] => (row.source === 'builtin' ? (EXERCISE_OTHER_NAMES[row.name] ?? []) : []);
