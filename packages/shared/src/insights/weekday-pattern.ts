// Weekday meal-slot pattern (P2a): "no breakfast logged on 6 of the last 8 Saturdays". Pure; the caller supplies one
// record per day the client logged anything. Looks at the 8 same-weekday dates before today (today is unfinished, so it
// is left out). A day counts as observed only if the client logged at least one meal that day; otherwise it is no data.
// Snack is never a slot, but a snack-only day is still an observed day.

import { addDays, isoWeekday, type IsoDate } from '../dates/dates';
import type { MealType } from '../food/meal-type';
import type { Sufficiency } from './stats';

export type PatternSlot = Extract<MealType, 'Breakfast' | 'Lunch' | 'Dinner'>;
export const PATTERN_SLOTS: readonly PatternSlot[] = ['Breakfast', 'Lunch', 'Dinner'];
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const WEEKDAY_PATTERN_WEEKS = 8;
export const MIN_OBSERVED = 5;
export const MIN_NOT_LOGGED = 4;
export const MIN_SHARE = 0.6;
export const MIN_OTHER_DAYS_RATE = 0.6;
const ENOUGH_OBSERVED = 6;
const HIGH_NOT_LOGGED = 6;

export type PatternDay = {
  date: IsoDate;
  /** Meal types logged that day (empty = nothing logged). */
  meals: readonly MealType[];
};

export type PatternWeekState = 'logged' | 'not_logged' | 'no_data' | 'not_on_plan';
export type WeekdayPatternResult = {
  triggered: boolean;
  sufficiency: Sufficiency;
  relevance: 'high' | 'medium' | null;
  periodKey: string;
  /** Oldest first, always 8 entries. */
  weeks: { date: IsoDate; state: PatternWeekState }[];
  observed: number;
  notLogged: number;
  /** notLogged / observed, 0 when nothing observed. */
  share: number;
  /** Share of the client's other observed days in the window on which this slot was logged; null if none. */
  otherDaysRate: number | null;
  from: IsoDate;
  to: IsoDate;
};

export type WeekdayPatternOpts = {
  /** Dates the client was not meant to be tracking (shown as not_on_plan, not counted). */
  notOnPlanDates?: readonly IsoDate[];
};

export function weekdayPattern(
  days: readonly PatternDay[],
  slot: PatternSlot,
  weekday: Weekday,
  today: IsoDate,
  opts: WeekdayPatternOpts = {},
): WeekdayPatternResult {
  const byDate = new Map<IsoDate, readonly MealType[]>();
  for (const d of days) byDate.set(d.date, d.meals);
  const off = new Set(opts.notOnPlanDates ?? []);

  // Latest same-weekday date strictly before today.
  const back = (((isoWeekday(today) - weekday - 1) % 7) + 7) % 7 + 1;
  const last = addDays(today, -back);
  const dates = Array.from({ length: WEEKDAY_PATTERN_WEEKS }, (_, i) => addDays(last, -7 * (WEEKDAY_PATTERN_WEEKS - 1 - i)));

  const weeks = dates.map((date) => {
    let state: PatternWeekState;
    const meals = byDate.get(date);
    if (off.has(date)) state = 'not_on_plan';
    else if (!meals || meals.length === 0) state = 'no_data';
    else state = meals.includes(slot) ? 'logged' : 'not_logged';
    return { date, state };
  });
  const observed = weeks.filter((w) => w.state === 'logged' || w.state === 'not_logged').length;
  const notLogged = weeks.filter((w) => w.state === 'not_logged').length;
  const share = observed === 0 ? 0 : notLogged / observed;

  const from = dates[0] as IsoDate;
  const to = last;
  let otherObserved = 0;
  let otherLogged = 0;
  for (const [date, meals] of byDate) {
    if (date < from || date >= today || isoWeekday(date) === weekday || meals.length === 0) continue;
    otherObserved++;
    if (meals.includes(slot)) otherLogged++;
  }
  const otherDaysRate = otherObserved === 0 ? null : otherLogged / otherObserved;

  const sufficiency: Sufficiency = observed >= ENOUGH_OBSERVED ? 'enough' : observed >= MIN_OBSERVED ? 'limited' : 'not_enough';
  const triggered =
    observed >= MIN_OBSERVED &&
    notLogged >= MIN_NOT_LOGGED &&
    share >= MIN_SHARE &&
    otherDaysRate !== null &&
    otherDaysRate >= MIN_OTHER_DAYS_RATE;
  const lastThreeMissed = weeks.slice(-3).every((w) => w.state === 'not_logged');
  const relevance = !triggered ? null : notLogged >= HIGH_NOT_LOGGED || lastThreeMissed ? 'high' : 'medium';

  return { triggered, sufficiency, relevance, periodKey: `meal:${slot}:${weekday}`, weeks, observed, notLogged, share, otherDaysRate, from, to };
}

/** Every slot and weekday that triggers, most not-logged days first (ties: weekday, then slot order). */
export function weekdayPatterns(days: readonly PatternDay[], today: IsoDate, opts: WeekdayPatternOpts = {}): WeekdayPatternResult[] {
  const out: WeekdayPatternResult[] = [];
  for (const weekday of [1, 2, 3, 4, 5, 6, 7] as const) {
    for (const slot of PATTERN_SLOTS) {
      const r = weekdayPattern(days, slot, weekday, today, opts);
      if (r.triggered) out.push(r);
    }
  }
  return out.sort((a, b) => b.notLogged - a.notLogged); // Array.sort is stable
}
