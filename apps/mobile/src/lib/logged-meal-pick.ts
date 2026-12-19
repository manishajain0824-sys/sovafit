// The logged meal tapped on Add food › Recent, handed to its picker screen (route params carry only small strings).
import type { LoggedMealCard } from '@caltracker/shared';

let picked: LoggedMealCard | null = null;

export const setPickedMeal = (m: LoggedMealCard | null): void => {
  picked = m;
};
export const getPickedMeal = (): LoggedMealCard | null => picked;
