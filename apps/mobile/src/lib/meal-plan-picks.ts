// The picks for one day's recipe-book meals, kept between Pick your meals and Review your picks (route params carry only
// small strings). One store for the day being picked; leaving the flow or confirming clears it. Confirm only saves the picks
// (a repeat replaces them), so a slot already saved in this run is skipped when a partly failed Confirm is tried again.
import { useSyncExternalStore } from 'react';
import type { IsoDate } from '@caltracker/shared';
import type { PickState } from './meal-plan-logic';

type Store = { day: IsoDate | null; picks: PickState; done: Record<string, true> };
let store: Store = { day: null, picks: {}, done: {} };
const listeners = new Set<() => void>();
const set = (next: Store) => {
  store = next;
  listeners.forEach((l) => l());
};

/** Starts (or resumes) picking for a day; another day starts empty. */
export function beginPicks(day: IsoDate): void {
  if (store.day !== day) set({ day, picks: {}, done: {} });
}
export const setPicks = (picks: PickState): void => set({ ...store, picks });
export const clearPicks = (): void => set({ day: null, picks: {}, done: {} });
/** A slot confirmed in this run is skipped when a partly failed Confirm is tried again. */
export const markDone = (itemId: string): void => set({ ...store, done: { ...store.done, [itemId]: true } });
export const isDone = (itemId: string): boolean => store.done[itemId] === true;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const usePicks = (): PickState => useSyncExternalStore(subscribe, () => store.picks);
