// What the Recipe Editor's picker sheets do (MJ, 24 Dec 2026): categories, servings, prep and cook time, an ingredient's
// unit. Pure, so tested; components/food/recipe-pickers.tsx draws them.
import { MAX_RECIPE_CATEGORIES, MAX_RECIPE_MINUTES, RECIPE_LIMITS, amountText, parseMinutes, parseYield, servingChoices, servingDisplay, toggleRecipeCategory, type RecipeCategory } from '@caltracker/shared';
import type { EditorLine } from './recipe-ingredients';

/** The common times, in minutes. */
export const MINUTE_CHOICES = ['5', '10', '15', '20', '30', '45', '60'] as const;
const MINUTE_STEP = 5;

/** Servings after one tap of − or +, from the number that is typed (1 when there is none). */
export function stepServings(text: string, way: 1 | -1): string {
  const now = parseYield(text);
  if (now === null) return String(RECIPE_LIMITS.yieldMin);
  return amountText(Math.min(RECIPE_LIMITS.yieldMax, Math.max(RECIPE_LIMITS.yieldMin, now + way)));
}

/** Minutes after one tap of − or +; '' (no time) at the bottom. */
export function stepMinutes(text: string, way: 1 | -1): string {
  const now = parseMinutes(text);
  const next = (typeof now === 'number' ? now : 0) + way * MINUTE_STEP;
  return next <= 0 ? '' : String(Math.min(MAX_RECIPE_MINUTES, next));
}

/** What was typed, kept to whole minutes. */
export const typedMinutes = (text: string): string => text.replace(/\D/g, '').slice(0, 4);

/** "10 min", "1 h", "1 h 30 min"; null when no time is set. */
export function minutesText(text: string): string | null {
  const n = parseMinutes(text);
  if (typeof n !== 'number') return text.trim() === '' ? null : text;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** A tap on a category: on or off, or refused because 12 are picked already. */
export function tapCategory(picked: readonly RecipeCategory[], c: RecipeCategory): { categories: RecipeCategory[]; refused: boolean } {
  return { categories: toggleRecipeCategory(picked, c), refused: !picked.includes(c) && picked.length >= MAX_RECIPE_CATEGORIES };
}

/** The line under the chips: all four lists count together. */
export const categoryLine = (picked: number, refused: boolean): string =>
  refused ? `${picked} of ${MAX_RECIPE_CATEGORIES} picked. Take one off first.` : `${picked} of ${MAX_RECIPE_CATEGORIES} categories picked`;

/** An ingredient's units: the food's own with their grams, then g and oz ("100 g" only for a line that already uses it). */
export function unitChoices(line: EditorLine): { label: string; shown: string; grams: string | null; on: boolean }[] {
  return servingChoices(line.snapshot.servings)
    .filter((o) => o.label !== '100 g' || line.servingLabel === '100 g')
    .map((o) => ({
      label: o.label,
      shown: servingDisplay(o.label),
      grams: o.label === 'g' || o.label === '100 g' ? null : `${o.grams < 10 ? amountText(Math.round(o.grams * 10) / 10) : Math.round(o.grams)} g`,
      on: o.label === line.servingLabel,
    }));
}
