// What is left of the client's day goal while picking from the recipe book (approved 30 Dec 2026, part 2): 10 % or less
// left is "close", past the goal is "over". It only informs; nothing is ever blocked.

import type { PlanMacros } from './meal-plan';

/** This share of the goal (or less) left counts as close to the limit. */
export const DAY_CLOSE_SHARE = 0.1;

export type DayLeftGoal = { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null };
export type DayLeftItem = { key: keyof PlanMacros; /** Whole number; negative when over. */ left: number; status: 'ok' | 'close' | 'over' };
export type DayLeft = {
  /** kcal first, then each gram goal that is set. */
  items: DayLeftItem[];
  close: DayLeftItem[];
  over: DayLeftItem[];
  /** Share of the kcal goal used, 0 to 1. */
  usedShare: number;
};

const KEYS = ['kcal', 'protein', 'carbs', 'fat'] as const;

/** Goal minus planned meals minus picks. Null without a calorie goal: no numbers and no alert. */
export function dayLeft(goal: DayLeftGoal | null, planned: PlanMacros, picks: PlanMacros): DayLeft | null {
  if (!goal || goal.kcal === null || !(goal.kcal > 0)) return null;
  const items = KEYS.flatMap((key): DayLeftItem[] => {
    const g = goal[key];
    if (g === null || !(g > 0)) return [];
    const left = Math.round(g - planned[key] - picks[key]) || 0;
    const status = left < 0 ? 'over' : left <= g * DAY_CLOSE_SHARE + 1e-9 ? 'close' : 'ok';
    return [{ key, left, status }];
  });
  return {
    items,
    close: items.filter((i) => i.status === 'close'),
    over: items.filter((i) => i.status === 'over'),
    usedShare: Math.min(1, Math.max(0, (planned.kcal + picks.kcal) / goal.kcal)),
  };
}

/** "88 kcal, 28 g carbs and 15 g fat" (amounts without a sign). */
export function leftList(items: readonly DayLeftItem[]): string {
  const parts = items.map((i) => {
    const n = Math.abs(i.left).toLocaleString('en-US');
    return i.key === 'kcal' ? `${n} kcal` : `${n} g ${i.key}`;
  });
  const last = parts.pop() ?? '';
  return parts.length > 0 ? `${parts.join(', ')} and ${last}` : last;
}
