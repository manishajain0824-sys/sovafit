// Step 2 of the Recipe Editor: the ingredient lines while they are edited. Pure, so tested.
import { ingredientGrams, scaleNutrients, type Nutrients, type RecipeFormIngredient } from '@caltracker/shared';

/** A line with a name of its own, so its amount box stays with it when lines are moved, added to or removed. */
export type EditorLine = RecipeFormIngredient & { key: string };

/** Gives a key to each line that has none; the others keep theirs. */
export function keyedLines(list: readonly (RecipeFormIngredient & { key?: string })[], newKey: () => string): EditorLine[] {
  return list.map((l) => ({ ...l, key: l.key ?? newKey() }));
}

/** The list with line `from` put at place `to`; unchanged for a place that is not in the list. */
export function moveLine<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from === to || from < 0 || to < 0 || from >= out.length || to >= out.length) return out;
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

const whole = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** "34 kcal" and "P 2 g · C 1 g · F 3 g" for one line at its amount. */
export function lineNumbers(line: RecipeFormIngredient): { kcal: string; macros: string; spoken: string } {
  const n = scaleNutrients(line.snapshot.per100g, ingredientGrams(line));
  return {
    kcal: `${whole(n.kcal)} kcal`,
    macros: `P ${whole(n.protein)} g · C ${whole(n.carbs)} g · F ${whole(n.fat)} g`,
    spoken: `${whole(n.kcal)} kilocalories, protein ${whole(n.protein)} grams, carbs ${whole(n.carbs)} grams, fat ${whole(n.fat)} grams`,
  };
}

/** The four numbers of the Nutrition card, as drawn: whole kcal, macros with one decimal ("5.0 g"). */
export function nutritionCells(n: Pick<Nutrients, 'kcal' | 'protein' | 'carbs' | 'fat'>): { label: string; value: string }[] {
  const g = (v: number) => {
    const [int, dec] = v.toFixed(1).split('.');
    return `${whole(Number(int))}.${dec} g`;
  };
  return [
    { label: 'kcal', value: whole(n.kcal) },
    { label: 'Protein', value: g(n.protein) },
    { label: 'Carbs', value: g(n.carbs) },
    { label: 'Fat', value: g(n.fat) },
  ];
}

/** The unit label in an ingredient row stops growing here. */
export const UNIT_LABEL_MAX_SCALE = 1.4;

/** About how wide a letter of the 13 px, weight 800 unit label is: thin letters 4.5, "m" and "w" 11, the rest 7.5. */
function unitLetter(c: string): number {
  if (" iljtfr.,'/()-".includes(c)) return 4.5;
  return 'mwMW'.includes(c) ? 11 : 7.5;
}

/**
 * Width of the unit boxes in the Recipe Editor's ingredient rows (Fable look, 27 Dec 2026: a fixed 62 cut "1 medium"
 * to "1 m…"). 62 as drawn for the drawing's short units ("slices", "pc", "g"); wider when a unit is longer, and the
 * same for every row so the boxes stay in one column; never over 96, so the name keeps its room (a still longer unit
 * shrinks a little, then ends in "…"). 23 is the box's padding, gap and caret. The label grows with the text size up
 * to UNIT_LABEL_MAX_SCALE, and the box with it.
 */
export function unitBoxWidth(labels: readonly string[], fontScale: number = 1): number {
  const k = Number.isFinite(fontScale) ? Math.min(UNIT_LABEL_MAX_SCALE, Math.max(1, fontScale)) : 1;
  let widest = 0;
  for (const label of labels) {
    let w = 0;
    for (const c of label) w += unitLetter(c);
    widest = Math.max(widest, w);
  }
  return Math.min(96, Math.max(62, Math.ceil(widest * k) + 23));
}
