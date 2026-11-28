/**
 * Superset exercises are told apart by colour AND number, not letters (approved logger board, 2026-11-28; "A1 / B1"
 * is gone). The colours are the design tokens `exercise1` … `exercise4` (blue, orange, teal, olive/yellow; no pink).
 * The number always shows with the colour, so colour is never the only cue.
 */

/** A superset holds at most 4 exercises (one colour each). */
export const MAX_SUPERSET_EXERCISES = 4;

export type ExerciseTone = 'exercise1' | 'exercise2' | 'exercise3' | 'exercise4';

const TONES: readonly ExerciseTone[] = ['exercise1', 'exercise2', 'exercise3', 'exercise4'];

/**
 * An exercise's number and colour token by its place in the superset (0-based). An older superset with more than 4
 * exercises repeats the colours from the start; the number never repeats.
 */
export function supersetExerciseMark(index: number): { number: number; tone: ExerciseTone } {
  return { number: index + 1, tone: TONES[index % TONES.length]! };
}
