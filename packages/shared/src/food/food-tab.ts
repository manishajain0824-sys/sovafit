// Food tab screen 1 (nutrition mockup v17, compact; MJ 20 Dec): the week strip's title, the kcal card's line,
// the Next up facts and the Today's plan list. Pure functions; the phone only draws them.

import { diffDays, type IsoDate } from '../dates/dates';
import { formatPlainDay, formatPlainLongWeekday, formatWeekRange } from '../dates/format';
import type { StripDay } from './food';
import { MEAL_PLAN_TEXT, type PlanSlotState } from './meal-plan';

const group = (n: number) => Math.round(n).toLocaleString('en-US');

/** The strip's title: "Last 7 days" on the week ending today, else the week's dates ("9–15 Dec"). */
export function stripTitle(days: readonly StripDay[], weeksBack: number): string {
  const first = days[0];
  if (!first) return '';
  return weeksBack <= 0 ? 'Last 7 days' : formatWeekRange(first.day);
}

/** The strip page (0 = the seven days ending today) that shows `day`. */
export function weeksBackOf(day: IsoDate, today: IsoDate): number {
  return Math.max(0, Math.floor(diffDays(day, today) / 7));
}

/** The "Today" jump on the Food strip: shown whenever the picked day is not today (the strip always shows the picked day's week, so another week implies another day). */
export function showTodayJump(selected: IsoDate, today: IsoDate): boolean {
  return selected !== today;
}

/** The strip title on one tight row, only while the Today pill shows on a narrow phone: "Last 7 days" becomes "7 days"; a range across a month or year loses the spaces round the dash and the years ("28 Dec–3 Jan"). */
export function compactStripTitle(title: string, pillShown: boolean, narrow: boolean): string {
  if (!pillShown || !narrow) return title;
  if (title === 'Last 7 days') return '7 days';
  return title.includes(' – ') ? title.replace(/ \d{4}/g, '').replace(' – ', '–') : title;
}

/** The one-letter weekday over a strip day ("W", "T"). */
export function dayInitial(d: StripDay): string {
  return d.dow.charAt(0);
}

/** The kcal card's number and words: "1,390" "kcal left of 1,800"; above the target, "150" "kcal above 1,800". */
export function kcalLeftLine(eaten: number, target: number | null): { headline: string; caption: string } {
  if (target === null) return { headline: group(eaten), caption: 'kcal eaten' };
  const diff = Math.round(target - eaten);
  return { headline: group(Math.abs(diff)), caption: diff < 0 ? `kcal above ${group(target)}` : `kcal left of ${group(target)}` };
}

/** "520 kcal · 42 g protein · 15 min"; protein and minutes only when known (and above 0). */
export function mealFactsLine(kcal: number, protein: number | null, minutes?: number | null): string {
  return [`${group(kcal)} kcal`, protein ? `${Math.round(protein)} g protein` : null, minutes ? `${minutes} min` : null].filter(Boolean).join(' · ');
}

/** The list header's line: "Planned 1,720 kcal · Eaten 410 kcal". */
export function planTotalsLine(planned: number | null, eaten: number | null): string {
  return `${MEAL_PLAN_TEXT.planned} ${planned === null ? '–' : group(planned)} kcal · ${MEAL_PLAN_TEXT.eaten} ${group(eaten ?? 0)} kcal`;
}

/** "Today's plan", or "Plan · Wed 23 Dec" on another day. */
export function planListTitle(day: IsoDate, today: IsoDate): string {
  return day === today ? 'Today’s plan' : `Plan · ${formatPlainDay(day)}`;
}

export type PlanRowKind = 'as_planned' | 'other' | 'next' | 'swapped' | 'planned';

/**
 * The status chip on one meal of the plan list. Logged: As planned (green tick) or what was eaten instead. Not logged:
 * Next up (the meal on the Next up card), Swapped (the client swapped it in), else Planned.
 */
export function planRowStatus(s: { state: PlanSlotState; open: boolean; swapped: boolean; isNext: boolean }): { kind: PlanRowKind; label: string } {
  // A meal swapped within the plan and then logged still follows the plan (mockup v18 draws no other label).
  if (!s.open && (s.state === 'as_planned' || s.state === 'swapped')) return { kind: 'as_planned', label: MEAL_PLAN_TEXT.asPlanned };
  if (!s.open && s.state === 'other') return { kind: 'other', label: MEAL_PLAN_TEXT.other };
  if (s.isNext) return { kind: 'next', label: 'Next up' };
  if (s.swapped) return { kind: 'swapped', label: 'Swapped' };
  return { kind: 'planned', label: MEAL_PLAN_TEXT.planned };
}

/**
 * The Next up card's "more" menu (mockup v19 screen 1 state 11, MJ 20 Dec): View recipe (only when the meal is a
 * recipe), then Log other; the sheet adds Cancel. The row sheet shows the same links as its footer.
 */
export function heroMoreLinks(hasRecipe: boolean): { key: 'recipe' | 'else'; label: string }[] {
  return [...(hasRecipe ? [{ key: 'recipe' as const, label: 'View recipe' }] : []), { key: 'else' as const, label: MEAL_PLAN_TEXT.logSomethingElse }];
}

/** The Next up card's main button: "Log this", or "Log on Wednesday" (disabled) on a day that has not come. */
export function heroLogLabel(day: IsoDate, today: IsoDate): string {
  return day > today ? `Log on ${formatPlainLongWeekday(day)}` : MEAL_PLAN_TEXT.logThis;
}

/**
 * The heading of a meal with several items (mockup v18 s1-state2/3): alternatives read "Choose one" with no total; the
 * items of one meal read "2 items" with the total ("615 kcal" in bold, "43 g protein" only when every item has protein).
 */
export function slotGroupHead(items: readonly { kcal: number; protein: number | null; altGroup?: number | null }[]): {
  choice: boolean;
  note: string;
  total: { kcal: string; rest: string | null } | null;
} {
  if (items.length > 1 && items.every((i) => i.altGroup != null)) return { choice: true, note: 'Choose one', total: null };
  const kcal = items.reduce((n, i) => n + i.kcal, 0);
  const known = items.every((i) => i.protein !== null);
  const protein = items.reduce((n, i) => n + (i.protein ?? 0), 0);
  return { choice: false, note: `${items.length} items`, total: { kcal: `${group(kcal)} kcal`, rest: known ? `${Math.round(protein)} g protein` : null } };
}
