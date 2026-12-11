import { isCardio } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import { COVERAGE_GROUP_IDS, coverageGroupsOf } from '../anatomy/exercise-muscles';
import type { CoverageGroupId } from '../anatomy/exercise-muscles';
import type { WorkoutDoc } from './schema';

/**
 * The Planner's one analytics calculation (Program Overview and Muscle Coverage both read it). Pure: no DB, no UI.
 *
 * Owner decisions (11 Dec 2026):
 * - Weekly volume counts an exercise's PRIMARY muscles only, and counts ALL its sets (warm-up and cool-down too);
 *   the working / warm-up / non-resistance split is returned alongside for display ("57 sets, 48 working").
 * - Coverage counts primary OR secondary as targeted. Targeted and missing are mutually exclusive and together
 *   cover every group.
 * - Full Program volume is the average per week.
 *
 * A pick-one block counts its first option only (the client does one), like countExercises. Substitutes are not counted.
 */

export const ANALYTICS_SCOPES = ['picked', 'week', 'full'] as const;
export type AnalyticsScope = (typeof ANALYTICS_SCOPES)[number];

export type ExerciseMuscles = { primary: readonly string[]; secondary: readonly string[] };

export type AnalyticsDoc = {
  doc: Pick<WorkoutDoc, 'id' | 'name' | 'sections' | 'blocks'>;
  /** How often it is done in the scope (a workout on 3 days of the week: 3). Ignored for 'picked' (always 1). */
  occurrences: number;
};

export type SetSplit = { total: number; working: number; warmUp: number; nonResistance: number };

export type CoverageHit = { workoutId: string; workoutName: string; exerciseId: string; exerciseName: string; role: 'primary' | 'secondary' };

export type GroupAnalytics = {
  id: CoverageGroupId;
  /** Sets of exercises whose primary muscles include the group (all sets), per week in a full program. */
  volume: SetSplit;
  /** Primary or secondary: at least one exercise targets it. */
  targeted: boolean;
  /** Which exercises (once each, a primary hit wins over a secondary one). */
  hits: CoverageHit[];
};

export type ProgramAnalytics = {
  scope: AnalyticsScope;
  /** Weeks the full-program volume is averaged over (1 for the other scopes). */
  weeks: number;
  totals: { workouts: number; exercises: number; sets: SetSplit };
  /** Every group, in COVERAGE_GROUP_IDS order. */
  groups: GroupAnalytics[];
  coverage: { targeted: CoverageGroupId[]; missing: CoverageGroupId[] };
  /** Library exercises with no muscle tags at all (they add to totals but to no group). */
  untaggedExerciseIds: string[];
};

const NON_RESISTANCE: readonly TrackingType[] = ['time', 'distance'];
const WARM_SECTION = /warm|cool/i;

const emptySplit = (): SetSplit => ({ total: 0, working: 0, warmUp: 0, nonResistance: 0 });

/** A set is warm-up (setType, or its section is a Warm-Up / Cool-down), else non-resistance (cardio, time, distance), else working. */
function setKind(setType: string, sectionName: string | null, trackingType: TrackingType): 'warmUp' | 'nonResistance' | 'working' {
  if (setType === 'warmup' || (sectionName !== null && WARM_SECTION.test(sectionName))) return 'warmUp';
  if (isCardio(trackingType) || NON_RESISTANCE.includes(trackingType)) return 'nonResistance';
  return 'working';
}

const addSplit = (into: SetSplit, from: SetSplit, factor: number) => {
  into.total += from.total * factor;
  into.working += from.working * factor;
  into.warmUp += from.warmUp * factor;
  into.nonResistance += from.nonResistance * factor;
};

export function programAnalytics(input: {
  scope: AnalyticsScope;
  docs: readonly AnalyticsDoc[];
  exerciseMuscles: ReadonlyMap<string, ExerciseMuscles> | Readonly<Record<string, ExerciseMuscles>>;
  /** Full program only: the number of weeks the volume is averaged over (at least 1). */
  weeks?: number | undefined;
}): ProgramAnalytics {
  const { scope, docs } = input;
  const weeks = scope === 'full' ? Math.max(1, Math.floor(input.weeks ?? 1)) : 1;
  const table = input.exerciseMuscles;
  const muscles = (id: string): ExerciseMuscles | undefined => {
    if (table instanceof Map) return (table as ReadonlyMap<string, ExerciseMuscles>).get(id);
    const rec = table as Readonly<Record<string, ExerciseMuscles>>;
    return Object.hasOwn(rec, id) ? rec[id] : undefined;
  };

  const totalSets = emptySplit();
  let workouts = 0;
  let exercises = 0;
  const volume = new Map<CoverageGroupId, SetSplit>(COVERAGE_GROUP_IDS.map((g) => [g, emptySplit()]));
  const hits = new Map<CoverageGroupId, CoverageHit[]>(COVERAGE_GROUP_IDS.map((g) => [g, []]));
  const untagged = new Set<string>();

  for (const { doc, occurrences } of docs) {
    const times = scope === 'picked' ? 1 : Math.max(0, occurrences);
    workouts += times;
    for (const block of doc.blocks) {
      const sectionName = doc.sections.find((s) => s.id === block.sectionId)?.name ?? null;
      const counted = block.kind === 'choice' ? block.exercises.slice(0, 1) : block.exercises;
      for (const ex of counted) {
        exercises += times;
        const split = emptySplit();
        for (const s of ex.sets) {
          split[setKind(s.setType, sectionName, ex.trackingType)] += 1;
          split.total += 1;
        }
        addSplit(totalSets, split, times);

        const m = muscles(ex.exerciseId);
        const primary = coverageGroupsOf(m?.primary ?? []);
        const secondary = coverageGroupsOf(m?.secondary ?? []);
        if (primary.length === 0 && secondary.length === 0) untagged.add(ex.exerciseId);
        for (const g of primary) addSplit(volume.get(g)!, split, times);
        const hit = (g: CoverageGroupId, role: CoverageHit['role']) => {
          const list = hits.get(g)!;
          if (!list.some((h) => h.workoutId === doc.id && h.exerciseId === ex.exerciseId)) {
            list.push({ workoutId: doc.id, workoutName: doc.name, exerciseId: ex.exerciseId, exerciseName: ex.exerciseName, role });
          }
        };
        for (const g of primary) hit(g, 'primary');
        for (const g of secondary) hit(g, 'secondary');
      }
    }
  }

  const perWeek = (s: SetSplit): SetSplit => {
    const out = emptySplit();
    addSplit(out, s, 1 / weeks);
    return out;
  };
  const groups: GroupAnalytics[] = COVERAGE_GROUP_IDS.map((id) => {
    const list = hits.get(id)!;
    return { id, volume: perWeek(volume.get(id)!), targeted: list.length > 0, hits: list };
  });

  return {
    scope,
    weeks,
    totals: { workouts, exercises, sets: totalSets },
    groups,
    coverage: {
      targeted: groups.filter((g) => g.targeted).map((g) => g.id),
      missing: groups.filter((g) => !g.targeted).map((g) => g.id),
    },
    untaggedExerciseIds: [...untagged],
  };
}
