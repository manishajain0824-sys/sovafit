import type { LogExerciseDoc, LogSetDoc } from './schema';

const MAX_WEIGHT_KG = 1000;
/** A weight times a factor, rounded to the 3 decimals a saved log keeps (so the doc and the saved log agree) and within the schema's limit. */
export const scaledKg = (kg: number, factor: number): number => Math.min(MAX_WEIGHT_KG, Math.round(kg * factor * 1000) / 1000);

/**
 * What one weight means when a swap changes between a total (barbell, machine) and a per-dumbbell weight ("each"):
 * the same load is half the number each, so going to each halves and going to a total doubles. (A pair of dumbbells
 * counts twice the entry, logs/volume.ts.)
 */
export const swapWeightFactor = (toEach: boolean): number => (toEach ? 0.5 : 2);

/**
 * The sets whose weight a free swap converted (total <-> each) and the client has not changed since: the swap's
 * snapshot (swappedFrom) has the set with a weight, the meaning differs from now, and the set's weight is exactly that
 * weight converted. Worked out from what the log saves, so it holds after an offline save and re-read. A set the client
 * edited is their own number; one edited back to the converted value, or un-ticked and ticked again with it, cannot be
 * told apart and counts as converted (empty is safer than a wrong number). Empty after Undo or a swap back to the
 * starting meaning. Such a weight never pre-fills another set (prefill.ts).
 */
export function convertedWeightSetIds(ex: Pick<LogExerciseDoc, 'exerciseId' | 'weightPerSide' | 'swappedFrom' | 'sets'>): ReadonlySet<string> {
  const snap = ex.swappedFrom;
  const out = new Set<string>();
  if (!snap || snap.exerciseId === ex.exerciseId) return out;
  const nowEach = ex.weightPerSide === true;
  if ((snap.weightPerSide === true) === nowEach) return out;
  const original = new Map(snap.sets.map((s) => [s.id, s.actualWeightKg]));
  for (const s of ex.sets as readonly LogSetDoc[]) {
    const was = original.get(s.id) ?? null;
    if (was !== null && s.actualWeightKg === scaledKg(was, swapWeightFactor(nowEach))) out.add(s.id);
  }
  return out;
}
