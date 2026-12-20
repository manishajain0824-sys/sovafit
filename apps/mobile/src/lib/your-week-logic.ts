// "Your week" (nutrition screen 5): builds the week's plan comparison from what the Food tab already reads. The maths
// (on plan, protein days, shares, top foods) is in packages/shared (your-week.ts); this only lines the days up.
import { MONTHS_SHORT, addDays, startOfWeek, type DayComparison, type IsoDate, type PlanSlotState } from '@caltracker/shared';
import { dayView, type EatenRow, type PlanData } from './meal-plan-logic';

/** The Monday-Sunday week that holds `day`. */
export function weekDates(day: IsoDate): IsoDate[] {
  const monday = startOfWeek(day);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** "14 to 20 Dec", or "28 Dec to 3 Jan" across a month end. */
export function weekRangeLabel(dates: readonly IsoDate[]): string {
  const part = (d: IsoDate) => ({ n: Number(d.slice(8, 10)), m: MONTHS_SHORT[Number(d.slice(5, 7)) - 1] });
  const a = part(dates[0]);
  const b = part(dates[dates.length - 1]);
  return a.m === b.m ? `${a.n} to ${b.n} ${b.m}` : `${a.n} ${a.m} to ${b.n} ${b.m}`;
}

/** The plan against the logged meals for each day of the week (days outside the plan come out as free). */
export function weekComparisons(data: PlanData, dates: readonly IsoDate[], today: IsoDate, meals: readonly EatenRow[], timeZone?: string): DayComparison[] {
  return dates.map((d) => dayView(data, d, today, meals.filter((m) => m.eatenOn === d), timeZone).comparison);
}

/** The grid's cell for a slot on a day that has not happened yet: nothing to say, so no "Not logged". */
export function gridState(state: PlanSlotState, date: IsoDate, today: IsoDate): PlanSlotState | 'upcoming' {
  return state === 'not_logged' && date > today ? 'upcoming' : state;
}
