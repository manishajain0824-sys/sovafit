// Second line of a full-database result row (search.tsx): the row's own stored serving through the shared foodResultLine.
// Per 100 g only when the row has no serving; a serving is never invented.
import { foodResultLine, type ServingOption, type UnitSystem } from '@caltracker/shared';

type Per100 = { kcal: number; protein: number; carbs: number; fat: number };

/** Weight setting decides the volume units: lb = cup / fl oz, kg = ml. */
export const unitSystemOf = (units: string | null): UnitSystem => (units === 'kg' ? 'metric' : 'us');

export function fullDatabaseLine(per100: Per100, servings: readonly ServingOption[], unitSystem: UnitSystem, isLiquid = false): string {
  const serving = servings.find((s) => s.grams > 0);
  if (!serving) return `${Math.round(per100.kcal)} kcal · P ${Math.round(per100.protein)} · C ${Math.round(per100.carbs)} · F ${Math.round(per100.fat)} per 100 g`;
  return foodResultLine({ serving, kcal: per100.kcal, p: per100.protein, c: per100.carbs, f: per100.fat, unitSystem, isLiquid });
}
