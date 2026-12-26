import type { WorkoutSetDoc } from './schema';

/**
 * Whether a copied kg is wrong for a substitute: its weight means something else than the main exercise's (a total for
 * a barbell, "each" for dumbbells), so the same number is not the same load. The ONE rule for the builder (a new
 * substitute gets no copied kg) and for saved plans (a client starts with the copy empty). Only a kg that equals the
 * main exercise's kg for the same set (by position) counts as a copy; any other number is the coach's own and stays.
 * Never writes to the plan: it returns new sets.
 */
export function withoutCopiedKg(
  main: { each: boolean; sets: readonly Pick<WorkoutSetDoc, 'targetWeightKg'>[] },
  sub: { each: boolean },
  subSets: readonly WorkoutSetDoc[],
): WorkoutSetDoc[] {
  if (main.each === sub.each) return [...subSets];
  return subSets.map((s, i) => {
    const m = main.sets[i]?.targetWeightKg ?? null;
    return m !== null && s.targetWeightKg === m ? { ...s, targetWeightKg: null } : s;
  });
}
