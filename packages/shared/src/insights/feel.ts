// The finish sheet's "How did it feel?" as a number the insight rules can compare (A1/I1 plan, PR 1). Pure.

import { FEELINGS, type Feeling } from '../logs/finish-note';

export type FeelScore = 1 | 2 | 3 | 4 | 5;

/** Easy 1, OK 2, Good 3, Hard 4, Max 5 (the order of FEELINGS). */
export function feelScore(feel: Feeling): FeelScore {
  return (FEELINGS.indexOf(feel) + 1) as FeelScore;
}

export function feelFromScore(score: number): Feeling | null {
  return Number.isInteger(score) && score >= 1 && score <= 5 ? (FEELINGS[score - 1] as Feeling) : null;
}

/** The score of a workout note's first line ("Felt: Hard" -> 4); null when there is no feeling in it. */
export function feelScoreFromNotes(notes: string | null): FeelScore | null {
  const first = (notes ?? '').split('\n')[0] ?? '';
  const feel = FEELINGS.find((f) => first === `Felt: ${f}`);
  return feel ? feelScore(feel) : null;
}
