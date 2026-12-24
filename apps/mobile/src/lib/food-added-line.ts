import { foodDayLabel, type DefaultMeal, type IsoDate } from '@caltracker/shared';

/** "Added Oat Bar to Lunch." + Undo on Food after an add (MJ, 24 Dec 2026): what Undo needs to take exactly that food out. */
export type FoodAddedLine = { food: string; mealId: string; key: string; meal: DefaultMeal; day: IsoDate };

/** Food keeps the day it shows; a food that went to another day has that day in the line, in the meal picker's words. */
export const addedMessage = (line: FoodAddedLine, shown: IsoDate, today: IsoDate): string =>
  `Added ${line.food} to ${line.meal}${line.day === shown ? '' : ` · ${foodDayLabel(line.day, today)}`}.`;

let waiting: FoodAddedLine | null = null;

/** Left by the food screen just before the add screens close; Food takes it, once, when it is in front again. */
export const leaveAddedLine = (line: FoodAddedLine): void => {
  waiting = line;
};
export const takeAddedLine = (): FoodAddedLine | null => {
  const line = waiting;
  waiting = null;
  return line;
};

type NavState = { index?: number; routes: readonly { name: string; state?: NavState }[] };
const inFront = (s: NavState | undefined) => (s ? s.routes[s.index ?? s.routes.length - 1] : undefined);

/**
 * True when closing the add screens shows the Food screen itself. They sit over the tabs, so what comes back is the tab
 * they were opened from: another tab (Today) or My meal plan gets no line. `state`: the stack the add screens are in.
 */
export function landsOnFood(state: NavState | undefined): boolean {
  const tabs = state?.routes[0];
  if (tabs?.name !== '(tabs)') return false;
  const tab = inFront(tabs.state);
  if (tab?.name !== '(food)') return false;
  const screen = inFront(tab.state);
  return !screen || screen.name === 'food'; // no state yet: the stack is on its first screen, Food
}
