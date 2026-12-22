// "Adjust before logging" a saved meal (Add food › Saved › Logged meals): a portion of the whole meal and a tick per food.

import type { LoggedItem } from './recent-foods';

/** The quick portion pills; the stepper reaches everything between. */
export const PORTION_PILLS: readonly number[] = [0.5, 1, 1.5, 2];
const MIN = 0.5;
const MAX = 20;

/** "½", "1", "1½", "2", "2½"; a portion is always a whole or a half. */
export function portionLabel(p: number): string {
  const whole = Math.floor(p);
  if (p - whole === 0.5) return whole === 0 ? '½' : `${whole}½`;
  return String(Math.round(p * 100) / 100);
}

/** One stepper press: half a portion up (1) or down (-1), kept within 0.5 to 20. */
export const stepPortion = (p: number, dir: 1 | -1): number => Math.min(MAX, Math.max(MIN, p + dir * 0.5));

/** Each food at its saved amount times the portion; `on[id] === false` leaves a food out. Feed the result to pickedTotal. */
export function adjustedRows(items: readonly LoggedItem[], on: Readonly<Record<string, boolean>>, portion: number): { item: LoggedItem; on: boolean; quantity: number }[] {
  return items.map((item) => ({ item, on: on[item.id] !== false, quantity: Math.round(item.quantity * portion * 100) / 100 }));
}
