import { foodDayLabel, type DefaultMeal, type IsoDate } from '@caltracker/shared';
import type { FoodAdd } from './add-food-flow';

/** "Added Oat Bar to Lunch." + Undo on Food after an add (MJ, 24 Dec 2026): what Undo needs to take exactly that food out. */
export type FoodAddedLine = { food: string; mealId: string; key: string; meal: DefaultMeal; day: IsoDate };

/** Food keeps the day it shows; a food that went to another day has that day in the line, in the meal picker's words. */
export const addedMessage = (line: FoodAddedLine, shown: IsoDate, today: IsoDate): string =>
  `Added ${line.food} to ${line.meal}${line.day === shown ? '' : ` · ${foodDayLabel(line.day, today)}`}.`;

/** An add that failed after its food screen was closed (MJ, 24 Dec 2026): Food says so, with Try again. */
export type FoodFailedLine = { failed: FoodAdd; userId: string; workspaceId: string };

/** The day (and meal) only when Food shows another day, like the Added line. */
export const failedMessage = (add: Pick<FoodAdd, 'food' | 'meal' | 'day'>, shown: IsoDate, today: IsoDate): string =>
  `Couldn't add ${add.food}${add.day === shown ? '' : ` to ${add.meal} · ${foodDayLabel(add.day, today)}`}.`;

type Line = FoodAddedLine | FoodFailedLine;
let addedWaiting: FoodAddedLine | null = null;
/** Failures Food has not shown yet, oldest first. */
let failures: FoodFailedLine[] = [];
let listener: (() => void) | null = null;
let signOuts = 0;

/**
 * Left by the food screen just before the add screens close; Food takes it, once, when it is in front again. A failure
 * not seen yet wins: then nothing is said about the food that went in, also not later.
 */
export const leaveAddedLine = (line: FoodAddedLine): void => {
  if (failures.length === 0) addedWaiting = line;
};
/** Changes at each sign-out: an add started before it leaves no line after it. */
export const lineTicket = (): number => signOuts;
/**
 * Left whenever the add fails: Food shows it at once when it is in front, otherwise when it next is. `again`: its Try
 * again failed with Food left, so it is the oldest and goes first.
 */
export const leaveFailedLine = (line: FoodFailedLine, ticket: number, again = false): void => {
  if (ticket !== signOuts) return;
  addedWaiting = null;
  failures = again ? [line, ...failures] : [...failures, line];
  listener?.();
};
/** The next line for Food: failures first, one at a time, oldest first. */
export const takeFoodLine = (): Line | null => {
  const [first, ...rest] = failures;
  failures = rest;
  const line = first ?? addedWaiting;
  addedWaiting = null;
  return line;
};
/** Food, while it is in front: `show` is called when a line arrives. Returns the way to stop. */
export const onFoodLine = (show: () => void): (() => void) => {
  listener = show;
  return () => {
    if (listener === show) listener = null;
  };
};
/** Sign-out: nothing of this account is said to the next one. */
export const forgetFoodLines = (): void => {
  addedWaiting = null;
  failures = [];
  signOuts += 1;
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
