// N4 meal plan views (coach web): the planned-vs-eaten grid, its week summary and the calendar's plan bar. Pure.
// Wording: "Not logged", never 0 kcal or "missed"; a difference is never red.
import { MEAL_PLAN_TEXT, SLOT_STATE_LABELS, addDays, cycleWeekOf, startOfWeek, planAdherence, type DayComparison, type IsoDate, type PlanSlotState } from '@caltracker/shared';
import type { PlanSpan } from '@/lib/meal-plan-client';

export type GridMark = 'tick' | 'swap' | 'pencil' | 'none' | 'dash';

export function gridCell(state: PlanSlotState): { mark: GridMark; label: string } {
  switch (state) {
    case 'as_planned':
      return { mark: 'tick', label: SLOT_STATE_LABELS.as_planned };
    case 'swapped':
      return { mark: 'swap', label: SLOT_STATE_LABELS.swapped };
    case 'other':
      return { mark: 'pencil', label: SLOT_STATE_LABELS.other };
    case 'not_logged':
      return { mark: 'none', label: MEAL_PLAN_TEXT.notLogged };
    case 'free':
      return { mark: 'dash', label: 'Free' };
  }
}

const avg = (values: number[]): number | null => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);

export type WeekSummary = { line: string; plannedPerDay: number | null; eatenPerDay: number | null };

/** "2 of 5 meals logged as planned"; planned per day over planned days; eaten per day over days with something logged. */
export function weekSummary(days: readonly DayComparison[]): WeekSummary {
  const a = planAdherence(days);
  return {
    line: a.plannedSlots === 0 ? 'Nothing planned this week' : `${a.asPlanned} of ${a.plannedSlots} meals logged as planned`,
    plannedPerDay: avg(days.flatMap((d) => (d.planned ? [d.planned.kcal] : []))),
    eatenPerDay: avg(days.flatMap((d) => (d.eaten ? [d.eaten.kcal] : []))),
  };
}

/** The thin "Meal plan: <name>" bar for the week starting on `monday`, or null when no plan covers any day of it. */
export function planBarForWeek(spans: readonly PlanSpan[], monday: IsoDate): { name: string; cycleLabel: string | null } | null {
  const sunday = addDays(monday, 6);
  const hit = spans.find((s) => s.startsOn <= sunday && s.endsOn >= monday);
  if (!hit) return null;
  const from = hit.startsOn > monday ? hit.startsOn : monday;
  return { name: hit.name, cycleLabel: hit.cycleWeeks > 1 ? `Week ${cycleWeekOf(hit.startsOn, from, hit.cycleWeeks)} of ${hit.cycleWeeks}` : null };
}

/** The plan bars for a calendar range (1, 2, 4 weeks or a month): one per plan that covers any day of it, in order.
 *  A "Week x of y" label shows only when the range is a single week. */
export function planBarsForRange(spans: readonly PlanSpan[], start: IsoDate, end: IsoDate): { name: string; cycleLabel: string | null }[] {
  const out: { name: string; cycleLabel: string | null }[] = [];
  const single = startOfWeek(start) === startOfWeek(end);
  for (let monday = startOfWeek(start); monday <= end; monday = addDays(monday, 7)) {
    const bar = planBarForWeek(spans, monday);
    if (bar && !out.some((b) => b.name === bar.name)) out.push({ name: bar.name, cycleLabel: single ? bar.cycleLabel : null });
  }
  return out;
}

export type WeekCounts = { asPlanned: number; swapped: number; other: number; notLogged: number; freeDays: number };

/** The numbers under the grid: planned meals by what happened (they add up to the planned meals) and the free days. */
export function weekCounts(days: readonly DayComparison[]): WeekCounts {
  const a = planAdherence(days);
  const freeDays = days.filter((d) => d.slots.length > 0 && d.slots.every((s) => s.state === 'free')).length;
  return { asPlanned: a.asPlanned, swapped: a.swapped, other: a.other, notLogged: a.notLogged, freeDays };
}
