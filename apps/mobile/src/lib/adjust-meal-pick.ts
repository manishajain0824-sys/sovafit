// The saved meal tapped on Add food › Saved, handed to its Adjust screen (route params carry only small strings).
import type { LoggedItem } from '@caltracker/shared';

export type AdjustMeal = { mealId: string; name: string; items: LoggedItem[] };

let picked: AdjustMeal | null = null;

export const setAdjustMeal = (m: AdjustMeal | null): void => {
  picked = m;
};
export const getAdjustMeal = (): AdjustMeal | null => picked;
