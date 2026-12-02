// The "Log a workout" sheet's search (owner-approved, 2 Dec 2026): shown only when the sheet lists more than
// WORKOUT_SEARCH_MIN workouts, it filters both groups live by the workout's name and the names of its exercises. Every
// typed word must be found (any order, case and accents ignored): a word matches the start of a word in the name or an
// exercise ("squat" finds "Back Squat", "lower parv" finds "Parv - Lower"), or, from 4 letters, any part of one written
// without spaces ("pushup" finds "Push-Up"). A plural finds the singular ("squats" finds "Squat"). Pure.
import { normalizeSearchText } from '@caltracker/shared';

/** The search field shows only when the sheet lists MORE than this many workouts (both groups together). */
export const WORKOUT_SEARCH_MIN = 8;

export const workoutSearchVisible = (total: number): boolean => total > WORKOUT_SEARCH_MIN;

/** The typed words, normalized; empty for a blank query. */
export function searchWords(query: string): string[] {
  const n = normalizeSearchText(query);
  return n === '' ? [] : n.split(' ');
}

/** What one typed word may be: itself, and without a plural "s" ("squats" -> "squat"). */
function formsOf(word: string): string[] {
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? [word, word.slice(0, -1)] : [word];
}

/**
 * True when every typed word is found in the workout's name or one of its exercise names (see the top of the file).
 * A blank query matches everything.
 */
export function workoutMatches(query: string, name: string, exerciseNames: readonly string[] = []): boolean {
  const want = searchWords(query);
  if (want.length === 0) return true;
  const texts = [name, ...exerciseNames].map(normalizeSearchText).filter((t) => t !== '');
  const words = texts.flatMap((t) => t.split(' '));
  const compact = texts.map((t) => t.replace(/ /g, ''));
  return want.every((w) =>
    formsOf(w).some((f) => words.some((x) => x.startsWith(f)) || (f.length >= 4 && compact.some((c) => c.includes(f)))),
  );
}

/** The exercise names of a planned workout (every block, a pick-one group's options too). */
export function planExerciseNames(plan: { blocks: ReadonlyArray<{ exercises: ReadonlyArray<{ exerciseName: string }> }> }): string[] {
  return plan.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseName));
}

/**
 * The sheet's two groups, each kept to the rows matching `query` (order unchanged). `coachNames` / `repeatNames` give
 * a row's name and its exercises' names.
 */
export function filterPicker<C, R>(
  groups: { coach: readonly C[]; repeat: readonly R[] },
  query: string,
  coachNames: (c: C) => { name: string; exercises: readonly string[] },
  repeatNames: (r: R) => { name: string; exercises: readonly string[] },
): { coach: C[]; repeat: R[] } {
  const keep = <T,>(rows: readonly T[], of: (t: T) => { name: string; exercises: readonly string[] }) =>
    rows.filter((r) => {
      const { name, exercises } = of(r);
      return workoutMatches(query, name, exercises);
    });
  return { coach: keep(groups.coach, coachNames), repeat: keep(groups.repeat, repeatNames) };
}

/** The empty state under a search that finds nothing. */
export const noMatchLine = (query: string): string => `No workouts match ‘${query.trim()}’`;
