import type { BlockKind } from './schema';
import { supersetExerciseMark, type ExerciseTone } from './superset-marks';

/** A superset's letter by its place among the workout's supersets: A … Z, then AA, AB … (a workout holds ≤ 30 blocks). */
export function supersetLetter(n: number): string {
  return n < 26 ? String.fromCharCode(65 + n) : `${supersetLetter(Math.floor(n / 26) - 1)}${supersetLetter(n % 26)}`;
}

/**
 * The badge on each card of a workout, block by block, in the order the coach sees them (the coach builder's list,
 * editor and Reorder all use this, so they always agree).
 *
 * Every block is one step of the workout and counts once, so a single exercise or a pick-one group shows its step
 * number ("3"). A superset's exercises show the superset's letter plus their place in it ("A1", "A2"); the letter
 * goes by the superset's order among supersets, as the client app labels them. So 1, A1, A2, 3 and A1, A2, 2: the
 * numbering never restarts after a superset.
 */
export function blockBadges(blocks: ReadonlyArray<{ kind: BlockKind; exercises: ReadonlyArray<unknown> }>): string[][] {
  let supersets = 0;
  return blocks.map((block, i) => {
    if (block.kind !== 'superset') return [String(i + 1)];
    const letter = supersetLetter(supersets++);
    return block.exercises.map((_, ei) => `${letter}${ei + 1}`);
  });
}

/** One card's badge: its text and, for a superset exercise, its colour token (else null). */
export type BlockMark = { text: string; tone: ExerciseTone | null };

/**
 * The badges as colour + number (approved logger board, 2026-11-28: no "A1 / B1"). Every block is one numbered step
 * ("3"); a superset's exercises show their place in it ("1", "2") on their exercise colour, the same colour and number
 * the logger uses. The superset's own name ("Superset A") is unchanged.
 */
export function blockMarks(blocks: ReadonlyArray<{ kind: BlockKind; exercises: ReadonlyArray<unknown> }>): BlockMark[][] {
  return blocks.map((block, i) => {
    if (block.kind !== 'superset') return [{ text: String(i + 1), tone: null }];
    return block.exercises.map((_, ei) => {
      const m = supersetExerciseMark(ei);
      return { text: String(m.number), tone: m.tone };
    });
  });
}
