/**
 * The bridge between the exercise library's muscle words (free-exercise-db's 17) and the body map's MuscleIds, so
 * exercises can be matched with flags, assessment findings and volume.
 */

import { MUSCLE_IDS, type MuscleId } from '../anatomy/muscles';

type Mapping = {
  /** What the word means: the muscles it trains. */
  muscles: readonly MuscleId[];
  /** Muscles the library has no word for that work alongside: for cautions, never for counting volume. */
  related?: readonly MuscleId[];
};

const MAP = {
  abdominals: { muscles: ['abs', 'obliques'], related: ['hip_flexors'] },
  abductors: { muscles: ['glute_medius', 'tfl'] },
  adductors: { muscles: ['adductors'] },
  biceps: { muscles: ['biceps'] },
  calves: { muscles: ['calves'], related: ['shins'] },
  chest: { muscles: ['chest'] },
  forearms: { muscles: ['forearms'] },
  glutes: { muscles: ['glute_max', 'glute_medius'] },
  hamstrings: { muscles: ['hamstrings'] },
  lats: { muscles: ['lats'] },
  'lower back': { muscles: ['lower_back'] },
  'middle back': { muscles: ['mid_lower_traps'] },
  neck: { muscles: ['neck'] },
  quadriceps: { muscles: ['quads'] },
  shoulders: { muscles: ['shoulders'], related: ['rotator_cuff'] },
  traps: { muscles: ['upper_traps'] },
  triceps: { muscles: ['triceps'] },
} as const satisfies Record<string, Mapping>;

export type LibraryMuscleWord = keyof typeof MAP;
export const LIBRARY_MUSCLE_WORDS = Object.keys(MAP) as LibraryMuscleWord[];

const BY_WORD = new Map<string, Mapping>(Object.entries(MAP));

/** The MuscleIds of an exercise's muscle words, once each, in catalogue order. Unknown words are ignored. */
export function muscleIdsOf(words: readonly string[], { related = false }: { related?: boolean } = {}): MuscleId[] {
  const found = new Set<MuscleId>();
  for (const word of words) {
    const m = BY_WORD.get(word.trim().toLowerCase());
    if (!m) continue;
    for (const id of m.muscles) found.add(id);
    if (related) for (const id of m.related ?? []) found.add(id);
  }
  return MUSCLE_IDS.filter((id) => found.has(id));
}
