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
 * The sets whose weight a swap or an Undo converted (total <-> each) and the client has not changed since: the saved
 * mark (swappedFrom.done, entry `convertedKg`) names the set and the kg it produced, and the set still has exactly that
 * kg. Read from what the log saves, so it holds after an offline save and re-read. A set the client changed is their
 * own number (it no longer equals the mark); one changed back to the same value, or un-ticked and ticked again with it,
 * cannot be told apart and counts as converted (empty is safer than a wrong number). Such a weight never pre-fills
 * another set (prefill.ts). No mark (an older log, a swap by an older build): none.
 */
export function convertedWeightSetIds(ex: Pick<LogExerciseDoc, 'swappedFrom' | 'sets'>): ReadonlySet<string> {
  const out = new Set<string>();
  const done = ex.swappedFrom?.done;
  if (!done) return out;
  const kg = new Map((ex.sets as readonly LogSetDoc[]).map((s) => [s.id, s.actualWeightKg]));
  for (const d of done) if (d.convertedKg !== undefined && kg.get(d.setId) === d.convertedKg) out.add(d.setId);
  return out;
}
