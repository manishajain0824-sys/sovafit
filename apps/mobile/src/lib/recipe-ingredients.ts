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
