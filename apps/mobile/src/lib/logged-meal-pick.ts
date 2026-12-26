// The logged meal tapped on Add food › Recent, handed to its picker screen (route params carry only small strings).
import type { LoggedMealCard } from '@caltracker/shared';

/**
 * A past meal as its picker needs it: the row's other sizes and servings are the list's own business. It keeps the row's
 * Remove key and time (main's #849).
 */
export type PickedMeal = Omit<LoggedMealCard, 'mealIds' | 'servings' | 'exact'>;

let picked: PickedMeal | null = null;
let sources: readonly string[] = [];

/** `from`: what the row it was opened from is called there (quick-add's sources), so both screens add under the same keys. */
export const setPickedMeal = (m: PickedMeal | null, from: readonly string[] = []): void => {
  picked = m;
  sources = from;
};
export const getPickedSources = (): readonly string[] => sources;
export const getPickedMeal = (): PickedMeal | null => picked;
