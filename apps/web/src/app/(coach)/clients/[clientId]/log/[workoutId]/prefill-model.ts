import type { ProgressionHistory, WorkoutDoc, WorkoutLogDoc } from '@caltracker/shared';
import type { LastTimes } from '@/lib/coach-session';

/** What the logger pre-fills from, per exercise id: last time and the Auto progression history. */
export type Prefill = { lastTimes: LastTimes; progression: ProgressionHistory };

/**
 * The exercises of the session whose last time was not asked for yet: the page loads it for the exercises there when it
 * opens, so one swapped in since has none.
 */
export function idsToAsk(log: Pick<WorkoutLogDoc, 'blocks'> | Pick<WorkoutDoc, 'blocks'> | null, asked: ReadonlySet<string>): string[] {
  const ids = log?.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)) ?? [];
  return [...new Set(ids)].filter((id) => !asked.has(id));
}

/** The page's own numbers win over the ones fetched since (a page refresh is newer). */
export const mergePrefill = (page: Prefill, fetched: Prefill): Prefill => ({
  lastTimes: { ...fetched.lastTimes, ...page.lastTimes },
  progression: { ...fetched.progression, ...page.progression },
});
