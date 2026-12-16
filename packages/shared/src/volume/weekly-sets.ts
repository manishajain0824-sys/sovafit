/**
 * Weekly sets per muscle group (workout-logic audit, PR 11), for planned weeks and logs: a set counts 1 for each group
 * it trains as primary and 0.5 as secondary; warm-ups are left out. Also how many days a week each group is trained,
 * and a low / typical / high guide band. The Planner's existing coverage counts (program-analytics.ts) are unchanged.
 */

import { COVERAGE_GROUP_IDS, coverageGroupsOf, type CoverageGroupId } from '../anatomy/exercise-muscles';
import type { ExerciseMuscles } from '../workouts/program-analytics';

/** One exercise on one day. `day` is any key for the training day (a date, or "week-weekday" in a plan). */
export type SetEntry = {
  day: string;
  muscles: ExerciseMuscles;
  /** Working sets only: leave warm-up, cool-down and cardio sets out of this number. */
  sets: number;
};

/** Sets a week: below `low` is low, above `high` is high, in between is typical. */
export type SetBand = { low: number; high: number };
/** Approved by the head coach (15 Dec 2026); the coach can override it per group. A guide, not a prescription. */
export const DEFAULT_SET_BAND: SetBand = { low: 10, high: 20 };

export type WeeklySetLevel = 'low' | 'typical' | 'high';
export type WeeklySets = { group: CoverageGroupId; sets: number; days: number; level: WeeklySetLevel };

/** Every group in the Planner's order, averaged over `weeks`. */
export function weeklySets(
  entries: readonly SetEntry[],
  weeks = 1,
  bands: Partial<Record<CoverageGroupId, SetBand>> = {},
): WeeklySets[] {
  const total = new Map<CoverageGroupId, number>();
  const days = new Map<CoverageGroupId, Set<string>>();
  for (const { day, muscles, sets } of entries) {
    if (!(sets > 0)) continue;
    const primary = coverageGroupsOf(muscles.primary);
    const secondary = coverageGroupsOf(muscles.secondary).filter((g) => !primary.includes(g));
    for (const [groups, share] of [[primary, 1], [secondary, 0.5]] as const) {
      for (const g of groups) {
        total.set(g, (total.get(g) ?? 0) + sets * share);
        // Frequency counts the days a group is a main target, not days it only helps.
        if (share === 1) days.set(g, (days.get(g) ?? new Set()).add(day));
      }
    }
  }
  const n = weeks > 0 ? weeks : 1;
  const round = (v: number) => Math.round((v / n) * 10) / 10;
  return COVERAGE_GROUP_IDS.map((group) => {
    const sets = round(total.get(group) ?? 0);
    const band = bands[group] ?? DEFAULT_SET_BAND;
    return { group, sets, days: round(days.get(group)?.size ?? 0), level: sets < band.low ? 'low' : sets > band.high ? 'high' : 'typical' };
  });
}
