// The preview's History: this workout's last sessions as total-load bars and one top-set line per exercise. Pure
// (volume, units and wording come from @caltracker/shared); the read is in preview-history-api.ts.
import { amrapResultOf, amrapResultText, doneBeforeSwapSetIds, formatLogVolume, formatResult, isAmrap, isAssistedName, loadText, logVolumeKg, localDateOf, weightUnitOf, type UnitsLike, type WorkoutLogDoc } from '@caltracker/shared';

/** Sessions drawn ("Total load, last 6 sessions"). */
export const HISTORY_SESSIONS = 6;
/** A top set needs two sessions to make a line ("Needs 2 sessions"). */
export const MIN_LINE_SESSIONS = 2;

export type HistorySession = { finishedAt: string; doc: WorkoutLogDoc };
/**
 * One session's best set of an exercise. `kind` is what "best" means: the heaviest weight, else (bodyweight) the most
 * reps, else (cardio, timed holds) the longest distance, else the longest time. `value` is that number, for the line.
 */
type LogExercise = WorkoutLogDoc['blocks'][number]['exercises'][number];

export type TopSet = {
  kind: 'weight' | 'reps' | 'distance' | 'time';
  value: number;
  weightKg: number | null;
  reps: number | null;
  durationS: number | null;
  distanceM: number | null;
  trackingType: LogExercise['trackingType'];
  /** Only on an assisted exercise: the weight is help, and the best is the least. */
  assisted?: true;
};
export type ExerciseLine = {
  exerciseId: string;
  name: string;
  sets: Array<TopSet | null>;
  topText: string | null;
  needsMore: boolean;
  /** Only ever done in AMRAPs: `topText` is the latest rounds and reps, and there is no line to draw. */
  amrap?: true;
};
export type PreviewHistory = {
  /** Oldest first, at most HISTORY_SESSIONS: the bars. */
  bars: Array<{ date: string; volumeKg: number; label: string }>;
  lines: ExerciseLine[];
  /** Nothing in this workout is lifted (bodyweight, cardio): total load would be 0 kg every time, so the bars are not drawn. */
  noLoad: boolean;
  empty: boolean;
};

/**
 * The best ticked set of one exercise in a session (null when none was ticked with a number). The heaviest weight when
 * any set had one; with no weight (bodyweight) the most reps; else the longest distance, else the longest time. Sets done
 * on another exercise before a swap are left out. Assisted: the least help, as in Last time (pastSummary): 0 is no help
 * at all, a drop set counts, a warm-up doesn't.
 */
function topSetOf(doc: WorkoutLogDoc, exerciseId: string): TopSet | null {
  let best: TopSet | null = null;
  const take = (t: TopSet) => {
    const rank = { weight: 3, reps: 2, distance: 1, time: 0 } as const;
    if (!best || rank[t.kind] > rank[best.kind] || (rank[t.kind] === rank[best.kind] && (t.assisted && t.kind === 'weight' ? t.value < best.value : t.value > best.value))) best = t;
  };
  for (const b of doc.blocks) {
    // An AMRAP's one set holds all its reps: never a "best set".
    if (isAmrap(b)) continue;
    for (const e of b.exercises) {
      if (e.exerciseId !== exerciseId) continue;
      const other = doneBeforeSwapSetIds(e);
      const assisted = isAssistedName(e.exerciseName);
      for (const s of e.sets) {
        if (s.completedAt === null || other.has(s.id) || (assisted && s.setType === 'warmup')) continue;
        const base = { weightKg: s.actualWeightKg, reps: s.actualReps, durationS: s.actualDurationS, distanceM: s.actualDistanceM, trackingType: e.trackingType, ...(assisted ? { assisted: true as const } : {}) };
        if (s.actualWeightKg !== null && (s.actualWeightKg > 0 || assisted)) take({ ...base, kind: 'weight', value: s.actualWeightKg });
        else if (s.actualReps !== null && s.actualReps > 0) take({ ...base, kind: 'reps', value: s.actualReps });
        else if (s.actualDistanceM !== null && s.actualDistanceM > 0) take({ ...base, kind: 'distance', value: s.actualDistanceM });
        else if (s.actualDurationS !== null && s.actualDurationS > 0) take({ ...base, kind: 'time', value: s.actualDurationS });
      }
    }
  }
  return best;
}

/** Shown in place of the load bars when nothing in the workout is lifted. */
export const NO_LOAD_NOTE = 'No weight lifted in this workout, so there is no total load.';

/**
 * The points of an exercise's line: the sessions whose best set is of the latest session's kind (weight, reps, distance
 * or time), as {session index, value}. A session of another kind is on a different scale, so it is left out, and the
 * line needs MIN_LINE_SESSIONS of these.
 */
export function linePoints(sets: ReadonlyArray<TopSet | null>): Array<{ i: number; value: number }> {
  const latest = [...sets].reverse().find((t) => t !== null);
  if (!latest) return [];
  return sets.flatMap((t, i) => (t && t.kind === latest.kind ? [{ i, value: t.value }] : []));
}

/** "Top set 59 kg" ("Top set 20 kg assist" when assisted) for a weighted exercise; "Best set 12 reps", "Best 1:00" or "Best 30:00 · 5 km" without a weight. */
function topText(t: TopSet, units: UnitsLike): string | null {
  if (t.kind === 'weight') return `Top set ${loadText(t.value, weightUnitOf(units), t.assisted ? 'assisted' : 'weight')}`;
  const text = formatResult({ reps: t.reps, weightKg: null, durationS: t.durationS, distanceM: t.distanceM }, t.trackingType, units);
  if (text === null) return null;
  return t.kind === 'reps' ? `Best set ${text}` : `Best ${text}`;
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
    if (!last) {
      const result = [...mine].reverse().map((s) => amrapResultOf(s.doc, ex.exerciseId)).find((r) => r !== null);
      if (result) return { exerciseId: ex.exerciseId, name: ex.name, sets, topText: amrapResultText(result.rounds, result.reps), needsMore: false, amrap: true };
    }
    return {
      exerciseId: ex.exerciseId,
      name: ex.name,
      sets,
      topText: last ? topText(last, units) : null,
      needsMore: linePoints(sets).length < MIN_LINE_SESSIONS,
    };
  });
  return { bars, lines, noLoad: bars.every((b) => b.volumeKg === 0), empty: mine.length === 0 };
}

/** The heading over the History sheet's rows: an AMRAP row is no top set (drawing 29 Dec, B). */
export const linesHeading = (lines: ReadonlyArray<Pick<ExerciseLine, 'amrap'>>): string => (lines.some((l) => l.amrap) ? 'By exercise' : 'Top set by exercise');
