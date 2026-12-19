// The logged meal tapped on Add food › Recent, handed to its picker screen (route params carry only small strings).
import type { LoggedMealCard } from '@caltracker/shared';

/** The meal, the food version each item re-adds at (by item id), and where the foods go. */
export type PickedMeal = { card: LoggedMealCard; versionOf: Record<string, string> };

let picked: PickedMeal | null = null;

export const setPickedMeal = (m: PickedMeal | null): void => {
  picked = m;
};
export const getPickedMeal = (): PickedMeal | null => picked;
