// Adding a food again from "Recent & frequent foods" or "Meals you logged": the food's newest version is logged only when
// the client sees no difference (calories, protein, carbs, fat and the serving they use are all the same). A corrected food
// then stops saving its old false zeros, and a food whose numbers or servings changed is logged exactly as the row shows.
// Compares the stored values, never rounded ones.

/** A food_versions row, as stored. */
export type StoredVersion = {
  id: string;
  kcal: number | string | null;
  protein_g: number | string | null;
  carbs_g: number | string | null;
  fat_g: number | string | null;
  servings: unknown;
};

const NUMBERS = ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const;

function sameNumber(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined || a === '' || b === null || b === undefined || b === '') return false;
  const x = Number(a);
  return Number.isFinite(x) && x === Number(b);
}

/** The food's own serving with this label, found the way the database finds it (any case, first match). */
function ownServing(servings: unknown, label: string): { label: string; grams: unknown } | null {
  if (!Array.isArray(servings)) return null;
  const want = label.trim().toLowerCase();
  for (const s of servings as ({ label?: unknown; grams?: unknown } | null)[]) if (s && typeof s.label === 'string' && s.label.toLowerCase() === want) return { label: s.label, grams: s.grams };
  return null;
}

/**
 * The version id to log: `newest` when nothing the client sees changes, else `logged`. A serving that neither version has
 * is "100 g", "g", "oz" or the client's own saved serving, which weigh the same whatever the version.
 */
export function versionToLog(logged: StoredVersion, newest: StoredVersion | null | undefined, servingLabel: string): string {
  if (!newest || newest.id === logged.id) return logged.id;
  if (!NUMBERS.every((k) => sameNumber(logged[k], newest[k]))) return logged.id;
  const was = ownServing(logged.servings, servingLabel);
  const is = ownServing(newest.servings, servingLabel);
  if (!was && !is) return newest.id;
  return was && is && was.label === is.label && sameNumber(was.grams, is.grams) ? newest.id : logged.id;
}
