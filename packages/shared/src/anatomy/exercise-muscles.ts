import { MUSCLE_IDS } from './muscles';
import type { MuscleId } from './muscles';
import type { MuscleChip } from '../exercises/search';

/**
 * The Planner's muscle-coverage taxonomy (owner decision, 11 Dec 2026): the coarser groups of the target design, not
 * the 22 anatomy regions of muscles.ts. Exercises are tagged with free-exercise-db names ("quadriceps", "middle back",
 * "abdominals": 17 of them), so 14 groups is about as fine as that data can honestly go: no group is unreachable by
 * the library's own tags, and none is split finer than the tags allow (the library has no "obliques", "hip flexors",
 * "rear delts" or "upper back" tag, so those would always read Missing). Where the library has two names for one
 * area they share a group: lats + middle back = Back, adductors + abductors = Hips, neck + traps = Traps.
 * The order is how the coach scans a body, top to bottom. Ids are stable: never rename or reuse one.
 */
export const COVERAGE_GROUP_IDS = [
  'chest',
  'back',
  'shoulders',
  'traps',
  'biceps',
  'triceps',
  'forearms',
  'core',
  'lower_back',
  'glutes',
  'quads',
  'hamstrings',
  'hips',
  'calves',
] as const;
export type CoverageGroupId = (typeof COVERAGE_GROUP_IDS)[number];

export const COVERAGE_GROUP_NAMES: Readonly<Record<CoverageGroupId, string>> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  traps: 'Traps & neck',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Forearms',
  core: 'Core',
  lower_back: 'Lower back',
  glutes: 'Glutes',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  hips: 'Hips (inner & outer thigh)',
  calves: 'Calves',
};

/** A library muscle name (lower case, trimmed) -> its group. Names are free-exercise-db's. */
const BY_LIBRARY_NAME: Readonly<Record<string, CoverageGroupId>> = {
  chest: 'chest',
  lats: 'back',
  'middle back': 'back',
  shoulders: 'shoulders',
  traps: 'traps',
  neck: 'traps',
  biceps: 'biceps',
  triceps: 'triceps',
  forearms: 'forearms',
  abdominals: 'core',
  'lower back': 'lower_back',
  glutes: 'glutes',
  quadriceps: 'quads',
  hamstrings: 'hamstrings',
  adductors: 'hips',
  abductors: 'hips',
  calves: 'calves',
};

/** The app's anatomy regions (MuscleId) -> group, for tags that come from the body map rather than the library. */
const BY_MUSCLE_ID: Readonly<Record<MuscleId, CoverageGroupId>> = {
  neck: 'traps',
  upper_traps: 'traps',
  mid_lower_traps: 'traps',
  chest: 'chest',
  shoulders: 'shoulders',
  rotator_cuff: 'shoulders',
  lats: 'back',
  biceps: 'biceps',
  triceps: 'triceps',
  forearms: 'forearms',
  abs: 'core',
  obliques: 'core',
  lower_back: 'lower_back',
  hip_flexors: 'hips',
  tfl: 'hips',
  glute_medius: 'glutes',
  glute_max: 'glutes',
  adductors: 'hips',
  quads: 'quads',
  hamstrings: 'hamstrings',
  shins: 'calves',
  calves: 'calves',
};

const KNOWN_IDS: ReadonlySet<string> = new Set(MUSCLE_IDS);

/** The coverage group of one muscle tag (a library name or a MuscleId), or null when it is not a known muscle. */
export function coverageGroupOf(muscle: string): CoverageGroupId | null {
  const key = muscle.trim().toLowerCase();
  const byName = Object.hasOwn(BY_LIBRARY_NAME, key) ? BY_LIBRARY_NAME[key] : undefined;
  if (byName) return byName;
  return KNOWN_IDS.has(key) ? BY_MUSCLE_ID[key as MuscleId] : null;
}

/** The groups of these muscle tags, once each, in COVERAGE_GROUP_IDS order. Unknown tags are skipped. */
export function coverageGroupsOf(muscles: readonly string[]): CoverageGroupId[] {
  const found = new Set<CoverageGroupId>();
  for (const m of muscles) {
    const g = coverageGroupOf(m);
    if (g) found.add(g);
  }
  return COVERAGE_GROUP_IDS.filter((g) => found.has(g));
}

/** The anatomy regions (body-map shapes) that make up a group, in MUSCLE_IDS order. */
export function coverageGroupRegions(group: CoverageGroupId): MuscleId[] {
  return MUSCLE_IDS.filter((id) => BY_MUSCLE_ID[id] === group);
}

/** The exercise picker's muscle chip that finds exercises for a group (the picker's chips are coarser than the groups). */
export const COVERAGE_GROUP_CHIP: Readonly<Record<CoverageGroupId, MuscleChip>> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  traps: 'Back',
  biceps: 'Arms',
  triceps: 'Arms',
  forearms: 'Arms',
  core: 'Core',
  lower_back: 'Back',
  glutes: 'Glutes',
  quads: 'Legs',
  hamstrings: 'Legs',
  hips: 'Legs',
  calves: 'Legs',
};

/**
 * The muscle names a coach can assign: free-exercise-db's 17, sorted. The database check on exercise_overrides
 * (20261212100000_exercise_override_muscles.sql) lists the same names: change both together.
 */
export const LIBRARY_MUSCLE_NAMES = [
  'abdominals',
  'abductors',
  'adductors',
  'biceps',
  'calves',
  'chest',
  'forearms',
  'glutes',
  'hamstrings',
  'lats',
  'lower back',
  'middle back',
  'neck',
  'quadriceps',
  'shoulders',
  'traps',
  'triceps',
] as const;
export type LibraryMuscleName = (typeof LIBRARY_MUSCLE_NAMES)[number];

const LIBRARY_NAMES: ReadonlySet<string> = new Set(LIBRARY_MUSCLE_NAMES);

/** A workspace's own muscles for an exercise (exercise_overrides): both lists set, or both null (not overridden). */
export type MuscleOverride = { primary: readonly string[] | null; secondary: readonly string[] | null };

/**
 * The muscles the Planner uses for an exercise: the coach's override before the built-in value. The two lists are
 * one answer, so a half-set override is ignored. An empty list is an answer (no secondary muscles), not "unset".
 */
export function mergeExerciseMuscles(
  base: { primary: readonly string[]; secondary: readonly string[] },
  override: MuscleOverride | null | undefined,
): { primary: readonly string[]; secondary: readonly string[] } {
  if (!override || override.primary === null || override.secondary === null) return base;
  return { primary: override.primary, secondary: override.secondary };
}

/** A coach's edit made safe to save: library names only, each once, and never both primary and secondary (primary wins). */
export function cleanMuscleEdit(edit: { primary: readonly string[]; secondary: readonly string[] }): { primary: LibraryMuscleName[]; secondary: LibraryMuscleName[] } {
  const known = (list: readonly string[]) => {
    const out = new Set<LibraryMuscleName>();
    for (const m of list) {
      const key = m.trim().toLowerCase();
      if (LIBRARY_NAMES.has(key)) out.add(key as LibraryMuscleName);
    }
    return out;
  };
  const primary = known(edit.primary);
  const secondary = [...known(edit.secondary)].filter((m) => !primary.has(m));
  return { primary: [...primary], secondary };
}
