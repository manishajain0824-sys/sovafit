/**
 * Balance hints for the Planner (workout-logic audit, PR 12): working sets of pushing vs pulling and knee vs hip
 * exercises, from the inferred movement pattern. Hints for the coach, from guesses by name; never a rule.
 */

import type { MovementPattern } from '../exercises/patterns';

export type BalanceHint = { id: 'push_pull' | 'knee_hip'; labels: [string, string]; sets: [number, number]; uneven: boolean };

const PAIRS: ReadonlyArray<{ id: BalanceHint['id']; labels: [string, string]; sides: [MovementPattern[], MovementPattern[]] }> = [
  { id: 'push_pull', labels: ['Push', 'Pull'], sides: [['horizontal_push', 'vertical_push'], ['horizontal_pull', 'vertical_pull']] },
  { id: 'knee_hip', labels: ['Knee', 'Hip'], sides: [['squat', 'lunge'], ['hinge']] },
];

/** A pair with no sets at all is left out. Uneven: at least 6 sets between them and one side over 1.5x the other. */
export function balanceHints(sets: ReadonlyMap<MovementPattern, number>): BalanceHint[] {
  return PAIRS.flatMap(({ id, labels, sides }) => {
    const [a, b] = sides.map((s) => Math.round(s.reduce((n, p) => n + (sets.get(p) ?? 0), 0) * 10) / 10) as [number, number];
    if (a + b === 0) return [];
    return [{ id, labels, sets: [a, b], uneven: a + b >= 6 && Math.max(a, b) > Math.min(a, b) * 1.5 }];
  });
}
