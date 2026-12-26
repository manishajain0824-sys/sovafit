// The logged meal tapped on Add food › Recent, handed to its picker screen (route params carry only small strings).
import type { LoggedMealCard } from '@caltracker/shared';

let picked: LoggedMealCard | null = null;
let sources: readonly string[] = [];

/** `from`: what the row it was opened from is called there (quick-add's sources), so both screens add under the same keys. */
export const setPickedMeal = (m: LoggedMealCard | null, from: readonly string[] = []): void => {
  picked = m;
  sources = from;
};
export const getPickedSources = (): readonly string[] => sources;
export const getPickedMeal = (): LoggedMealCard | null => picked;
