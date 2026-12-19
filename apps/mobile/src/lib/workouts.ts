// Pure helpers for the client's calendar screens. No Supabase client here, so they run in unit tests;
// the fetchers live in ./workouts-api.ts.
import { demoUrl } from './demo-link';
import { programDayOf, type ProgramDay } from './workouts-plan';
import { WORKOUT_TREE_SELECT, addDays, countExercises, formatPlainDay, formatPlainDayMonth, formatPlainWeekday, groupDropSets, supersetLetter, youtubeFormSearchUrl, type BlockKind, type IsoDate, type SetType } from '@caltracker/shared';

export type WorkoutSummary = {
  id: string;
  name: string;
  scheduledOn: IsoDate;
  exerciseCount: number;
  programName: string | null;
  /** The program week and day this workout stands for; null for a one-off (and when not read, as offline). */
  programDay?: ProgramDay | null;
};

/**
 * PostgREST select for a calendar card: name, date, program (with its week and day) and exercise count (no sets; a
 * pick-one group counts once).
 */
export const WORKOUT_SUMMARY_SELECT =
  'id, name, scheduled_on, planned_on, program_assignments(program_name, start_date), workout_blocks(kind, workout_exercises(count))';

export type WorkoutSummaryRow = {
  id: string;
  name: string;
  scheduled_on: string | null;
  planned_on?: string | null;
  program_assignments: { program_name: string; start_date?: string } | null;
  workout_blocks: Array<{ kind: BlockKind; workout_exercises: Array<{ count: number }> }>;
};

export function toWorkoutSummary(row: WorkoutSummaryRow): WorkoutSummary {
  return {
    id: row.id,
    name: row.name,
    scheduledOn: row.scheduled_on ?? '',
    exerciseCount: countExercises(
      row.workout_blocks.map((b) => ({ kind: b.kind, exercises: b.workout_exercises.reduce((m, e) => m + Number(e.count), 0) })),
    ),
    programName: row.program_assignments?.program_name ?? null,
    // A copy moved to another day still stands for its program day (planned_on).
    programDay: row.program_assignments?.start_date
      ? programDayOf(row.program_assignments.start_date, row.planned_on ?? row.scheduled_on)
      : null,
  };
}

/** The seven days from `from` (a Monday), each with its workouts in the order given. Empty days included. */
export function groupByDay(items: WorkoutSummary[], from: IsoDate): Array<{ date: IsoDate; items: WorkoutSummary[] }> {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(from, i);
    return { date, items: items.filter((it) => it.scheduledOn === date) };
  });
}

/** A client with no workouts at all yet (none past or future) sees the first-time welcome instead of "Rest day". */
export function isFirstTimeClient(anyWorkouts: readonly WorkoutSummary[]): boolean {
  return anyWorkouts.length === 0;
}

/**
 * The workout tree's select with each exercise's own video link and the coach's pinned ones embedded, so a workout
 * and its form videos arrive in one request (build 18; it used to be the tree, then two more reads).
 */
export const WORKOUT_DETAIL_SELECT = WORKOUT_TREE_SELECT.replace(
  'tempo, exercises(name, tracking_type, tracking_type_v2, per_side, equipment), ',
  'tempo, exercises(name, tracking_type, tracking_type_v2, per_side, equipment, youtube_url, exercise_overrides(workspace_id, youtube_url)), ',
);

type DetailExerciseRow = {
  exercise_id?: unknown;
  exercises?: { youtube_url?: unknown; exercise_overrides?: unknown } | null;
};

/**
 * The video rows resolveVideoUrls() takes, read from a tree fetched with WORKOUT_DETAIL_SELECT. Only the pinned
 * links of the workout's own workspace count (RLS may show another of the client's coaches' too). Tolerant of
 * missing or odd values: those exercises simply fall back to the YouTube search.
 */
export function embeddedVideoRows(
  row: { workout_blocks?: unknown },
  workspaceId: string,
): { own: { id: string; youtube_url: string | null }[]; pinned: { exercise_id: string; youtube_url: string | null }[] } {
  const own: { id: string; youtube_url: string | null }[] = [];
  const pinned: { exercise_id: string; youtube_url: string | null }[] = [];
  const blocks = Array.isArray(row.workout_blocks) ? (row.workout_blocks as { workout_exercises?: unknown }[]) : [];
  for (const b of blocks) {
    const exercises = Array.isArray(b?.workout_exercises) ? (b.workout_exercises as DetailExerciseRow[]) : [];
    for (const e of exercises) {
      if (typeof e?.exercise_id !== 'string') continue;
      const ex = e.exercises;
      if (!ex) continue;
      own.push({ id: e.exercise_id, youtube_url: typeof ex.youtube_url === 'string' ? ex.youtube_url : null });
      const overrides = Array.isArray(ex.exercise_overrides) ? (ex.exercise_overrides as { workspace_id?: unknown; youtube_url?: unknown }[]) : [];
      for (const o of overrides) {
        if (o?.workspace_id !== workspaceId) continue;
        pinned.push({ exercise_id: e.exercise_id, youtube_url: typeof o.youtube_url === 'string' ? o.youtube_url : null });
      }
    }
  }
  return { own, pinned };
}

/** Form video per exercise: the coach's pinned link, else the exercise's own, else a YouTube search. */
export function resolveVideoUrls(
  exercises: ReadonlyArray<{ exerciseId: string; exerciseName: string }>,
  ownVideos: ReadonlyArray<{ id: string; youtube_url: string | null }>,
  overrides: ReadonlyArray<{ exercise_id: string; youtube_url: string | null }>,
): Record<string, string> {
  const own = new Map(ownVideos.map((e) => [e.id, e.youtube_url]));
  const pinned = new Map(overrides.map((o) => [o.exercise_id, o.youtube_url]));
  const urls: Record<string, string> = {};
  for (const ex of exercises) {
    // A stored link that is not a real YouTube video link is skipped, so a bad row can't be opened.
    urls[ex.exerciseId] =
      demoUrl(pinned.get(ex.exerciseId)) ?? demoUrl(own.get(ex.exerciseId)) ?? youtubeFormSearchUrl(ex.exerciseName);
  }
  return urls;
}

/** Short weekday name of a calendar date, e.g. "Thu". */
export const weekdayShort = formatPlainWeekday;

/** "12 Nov": day and short month, read straight from the YYYY-MM-DD string. */
export const formatDayMonth = formatPlainDayMonth;

/** "Thu 12 Nov". */
export const formatDayLabel = formatPlainDay;

/** Up to two initials for an avatar: first letters of the first and last words. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

/** "A or B", "A, B or C": the options of a pick-one group, as the phone writes them. */
export function orList(names: ReadonlyArray<string>): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/**
 * Letter per block for labelling superset exercises (A1, A2…): supersets are lettered in order among supersets only
 * (first A, second B, … Z, then AA); other blocks get null. The letters come from the shared supersetLetter, the same
 * ones the coach's builder shows (its blockBadges).
 */
export function supersetLetters(blocks: ReadonlyArray<{ kind: 'straight' | 'superset' | 'choice' }>): Array<string | null> {
  let n = 0;
  return blocks.map((b) => (b.kind === 'superset' ? supersetLetter(n++) : null));
}

/**
 * Rounds per block: the most non-drop sets any of its exercises has. Throws (via groupDropSets) on a drop set
 * with nothing before it, so the detail screen calls this while loading and shows its error state, rather than
 * hitting the throw while drawing and crashing.
 */
export function blockRounds(
  blocks: ReadonlyArray<{ exercises: ReadonlyArray<{ sets: ReadonlyArray<{ setType: SetType }> }> }>,
): number[] {
  return blocks.map((b) => Math.max(0, ...b.exercises.map((e) => groupDropSets(e.sets).length)));
}
