// The preview's History: this workout's last sessions as total-load bars and one top-set line per exercise. Pure
// (volume, units and wording come from @caltracker/shared); the read is in preview-history-api.ts.
import { formatLogVolume, formatWeight, logVolumeKg, localDateOf, type UnitsLike, type WorkoutLogDoc } from '@caltracker/shared';

/** Sessions drawn ("Total load, last 6 sessions"). */
export const HISTORY_SESSIONS = 6;
/** A top set needs two sessions to make a line ("Needs 2 sessions"). */
export const MIN_LINE_SESSIONS = 2;

export type HistorySession = { finishedAt: string; doc: WorkoutLogDoc };
export type TopSet = { weightKg: number; reps: number | null };
export type ExerciseLine = { exerciseId: string; name: string; sets: Array<TopSet | null>; topText: string | null; needsMore: boolean };
export type PreviewHistory = {
  /** Oldest first, at most HISTORY_SESSIONS: the bars. */
  bars: Array<{ date: string; volumeKg: number; label: string }>;
  lines: ExerciseLine[];
  empty: boolean;
};

/** The heaviest ticked set of one exercise in a session (null when none had a weight). */
function topSetOf(doc: WorkoutLogDoc, exerciseId: string): TopSet | null {
  let best: TopSet | null = null;
  for (const b of doc.blocks) {
    for (const e of b.exercises) {
      if (e.exerciseId !== exerciseId) continue;
      for (const s of e.sets) {
        if (s.completedAt === null || s.actualWeightKg === null || s.actualWeightKg <= 0) continue;
        if (!best || s.actualWeightKg > best.weightKg) best = { weightKg: s.actualWeightKg, reps: s.actualReps };
      }
    }
  }
  return best;
}

/** Sessions that did any of `exercises`, newest first in; the last six, oldest first, out. */
export function buildPreviewHistory(
  sessions: readonly HistorySession[],
  exercises: ReadonlyArray<{ exerciseId: string; name: string }>,
  units: UnitsLike,
  timeZone: string,
): PreviewHistory {
  const ids = new Set(exercises.map((e) => e.exerciseId));
  const mine = sessions
    .filter((s) => s.doc.blocks.some((b) => b.exercises.some((e) => ids.has(e.exerciseId))))
    .slice(0, HISTORY_SESSIONS)
    .reverse();
  const bars = mine.map((s) => {
    // Only this workout's exercises count toward its load.
    const volumeKg = logVolumeKg({ ...s.doc, blocks: s.doc.blocks.map((b) => ({ ...b, exercises: b.exercises.filter((e) => ids.has(e.exerciseId)) })) });
    return { date: localDateOf(s.finishedAt, timeZone), volumeKg, label: formatLogVolume(volumeKg, units) };
  });
  const lines = exercises.map((ex): ExerciseLine => {
    const sets = mine.map((s) => topSetOf(s.doc, ex.exerciseId));
    const done = sets.filter((t): t is TopSet => t !== null);
    const last = done[done.length - 1];
    return {
      exerciseId: ex.exerciseId,
      name: ex.name,
      sets,
      topText: last ? `Top set ${formatWeight(last.weightKg, units)}` : null,
      needsMore: done.length < MIN_LINE_SESSIONS,
    };
  });
  return { bars, lines, empty: mine.length === 0 };
}
