// The "Log a workout" sheet's search (owner-approved, 2 Dec 2026): shown whenever the sheet lists any workout (owner,
// 2 Dec: "have it there for any quantity"), it filters both groups live by the workout's name and the names of its exercises. Every
// typed word must be found (any order, case and accents ignored): a word matches the start of a word in the name or an
// exercise ("squat" finds "Back Squat", "lower parv" finds "Parv - Lower"), or, from 4 letters, any part of one written
// without spaces. Plurals and endings go through the shared formsOf ("squats", "squatting", "presses", "flies").
// Two neighbouring typed words may also match as one ("push ups" finds "Pushup", "pushups" finds "Push-Up"). A number
// matches only a whole number ("1" never finds "Day 10"). Pure.
import { formsOf, normalizeSearchText } from '@caltracker/shared';

/** The search field shows when the sheet lists MORE than this many workouts (both groups together): any at all. */
export const WORKOUT_SEARCH_MIN = 0;

export const workoutSearchVisible = (total: number): boolean => total > WORKOUT_SEARCH_MIN;

/** The typed words, normalized; empty for a blank or punctuation-only query (which filters nothing). */
export function searchWords(query: string): string[] {
  const n = normalizeSearchText(query);
  return n === '' ? [] : n.split(' ');
}

const NUMBER = /^\p{N}+$/u;

/**
 * True when every typed word is found in the workout's name or one of its exercise names (see the top of the file).
 * A blank or punctuation-only query matches everything.
 */
export function workoutMatches(query: string, name: string, exerciseNames: readonly string[] = []): boolean {
  const want = searchWords(query);
  if (want.length === 0) return true;
  const texts = [name, ...exerciseNames].map(normalizeSearchText).filter((t) => t !== '');
  const words = texts.flatMap((t) => t.split(' '));
  const compact = texts.map((t) => t.replace(/ /g, ''));
  const found = (w: string): boolean =>
    NUMBER.test(w)
      ? words.includes(w)
      : formsOf(w).some((f) => words.some((x) => x.startsWith(f)) || (f.length >= 4 && compact.some((c) => c.includes(f))));
  // Each word on its own, or joined with the next one ("push ups" -> "pushups"; never a number); tries both ways.
  const from = (i: number): boolean =>
    i >= want.length ||
    (found(want[i]) && from(i + 1)) ||
    (i + 1 < want.length && !NUMBER.test(want[i]) && !NUMBER.test(want[i + 1]) && found(want[i] + want[i + 1]) && from(i + 2));
  return from(0);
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
