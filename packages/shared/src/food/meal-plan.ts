// N4 meal plans: a coach's 1-4 week repeating plan turned into what a client sees each day, plus the planned-vs-eaten
// comparison. Pure, no database. A plan never changes the client's targets; it is only checked against them.
// Wording is neutral: no fasting, skipping, eating windows or "missed"; an unplanned day is a "Free day".

import { addDays, diffDays, isoWeekday, startOfWeek, type IsoDate } from '../dates/dates';
import { findBannedWord } from './day-feedback';
import { MEAL_TYPES, mealTypeForTime, type MealType } from './meal-type';

export const MEAL_PLAN_SLOTS = MEAL_TYPES;
export type MealPlanSlot = MealType;
export const MEAL_PLAN_LIMITS = {
  nameMax: 60,
  noteMax: 500,
  maxCycleWeeks: 4,
  maxItemsPerDay: 40,
  maxItemsPerVersion: 400,
  maxPosition: 9,
  maxChoices: 3,
  maxAssignmentWeeks: 26,
} as const;
/** A meal or day within this share of its target (per kcal, protein, carbs, fat) counts as fitting. */
export const FIT_TOLERANCE = 0.1;

export type PlanMacros = { kcal: number; protein: number; carbs: number; fat: number };
export type PlanItem = PlanMacros & {
  id: string;
  /** Cycle week 1-4. */
  week: number;
  /** ISO weekday, Monday = 1. */
  day: number;
  slot: MealPlanSlot;
  position: number;
  name: string;
  /** Items of one slot sharing a non-null group are "or" choices (at most 3); the first counts in totals. */
  altGroup?: number | null;
};
export type PlanVersion = { id: string; cycleWeeks: number; items: readonly PlanItem[] };
export type PlanAssignment = { id: string; startsOn: IsoDate; endsOn?: IsoDate | null };
/** A coach's change to one slot of one date: new items, or `cleared` (nothing planned in that slot). */
export type PlanOverride = { day: IsoDate; slot: MealPlanSlot; items?: readonly PlanItem[]; cleared?: boolean };

export type PlanSlotDay = { slot: MealPlanSlot; items: PlanItem[] };
export type PlanDay = {
  date: IsoDate;
  /** False before the start, after the end, or with no assignment. */
  inPlan: boolean;
  /** Cycle week (1-4) the date falls in; null when not in the plan. */
  cycleWeek: number | null;
  slots: PlanSlotDay[];
  /** True when nothing is planned for the day: shown as "Free day", the client logs freely. */
  free: boolean;
};

const ZERO: PlanMacros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
const r1 = (n: number) => Math.round(n * 10) / 10;

export function emptyPlanDay(date: IsoDate): PlanDay {
  return { date, inPlan: false, cycleWeek: null, slots: MEAL_PLAN_SLOTS.map((slot) => ({ slot, items: [] })), free: true };
}

/** The 1-based cycle week of `date` for an assignment starting on `startsOn` (weeks are Monday-first). */
export function cycleWeekOf(startsOn: IsoDate, date: IsoDate, cycleWeeks: number): number {
  const weeks = Math.floor(diffDays(startOfWeek(startsOn), startOfWeek(date)) / 7);
  return ((weeks % cycleWeeks) + cycleWeeks) % cycleWeeks + 1;
}

/** What the plan puts on `date`: the cycle's items for that week and weekday, with the coach's overrides applied. */
export function planDay(
  version: PlanVersion | null,
  assignment: PlanAssignment | null,
  overrides: readonly PlanOverride[],
  date: IsoDate,
): PlanDay {
  const out = emptyPlanDay(date);
  if (!version || !assignment) return out;
  if (date < assignment.startsOn || (assignment.endsOn && date > assignment.endsOn)) return out;
  const week = cycleWeekOf(assignment.startsOn, date, version.cycleWeeks);
  const weekday = isoWeekday(date);
  const base = version.items.filter((i) => i.week === week && i.day === weekday);
  out.inPlan = true;
  out.cycleWeek = week;
  for (const s of out.slots) {
    const ov = overrides.find((o) => o.day === date && o.slot === s.slot);
    const src = ov ? (ov.cleared ? [] : (ov.items ?? [])) : base.filter((i) => i.slot === s.slot);
    s.items = [...src].sort((a, b) => a.position - b.position);
  }
  out.free = out.slots.every((s) => s.items.length === 0);
  return out;
}

/** Items that count towards totals: every plain item, and the first option of each "or" group. */
export function countedItems(items: readonly PlanItem[]): PlanItem[] {
  const seen = new Set<number>();
  const out: PlanItem[] = [];
  for (const i of [...items].sort((a, b) => a.position - b.position)) {
    if (i.altGroup != null) {
      if (seen.has(i.altGroup)) continue;
      seen.add(i.altGroup);
    }
    out.push(i);
  }
  return out;
}

export function sumMacros(items: readonly PlanMacros[]): PlanMacros {
  const t = items.reduce((a, i) => ({ kcal: a.kcal + i.kcal, protein: a.protein + i.protein, carbs: a.carbs + i.carbs, fat: a.fat + i.fat }), ZERO);
  return { kcal: Math.round(t.kcal), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat) };
}

export function planSlotTotals(slot: PlanSlotDay): PlanMacros {
  return sumMacros(countedItems(slot.items));
}

/** Planned totals for a day; null when nothing is planned (a free day). */
export function planDayTotals(day: PlanDay): PlanMacros | null {
  if (day.free) return null;
  return sumMacros(day.slots.flatMap((s) => countedItems(s.items)));
}

// ---- fit check -------------------------------------------------------------------------------------------------------

export type Fit = { kind: 'fits' } | { kind: 'under'; pct: number } | { kind: 'over'; pct: number } | { kind: 'free' };

/** One number against its target: within 10% fits; otherwise under/over with the whole-percent difference (rounded up,
 *  so a miss never shows as "10%"). A null planned value is a free day. */
export function fitCheck(planned: number | null, target: number | null, tolerance = FIT_TOLERANCE): Fit {
  if (planned == null) return { kind: 'free' };
  if (target == null || target <= 0) return { kind: 'fits' };
  const ratio = (planned - target) / target;
  if (Math.abs(ratio) <= tolerance + 1e-9) return { kind: 'fits' };
  const pct = Math.ceil(Math.abs(ratio) * 100 - 1e-9);
  return ratio < 0 ? { kind: 'under', pct } : { kind: 'over', pct };
}

export type MacroFit = Record<keyof PlanMacros, Fit> & { allFit: boolean };

/** kcal, protein, carbs and fat each checked against the target. `planned` null = free. */
export function macroFit(planned: PlanMacros | null, target: PlanMacros): MacroFit {
  const f = (k: keyof PlanMacros) => fitCheck(planned ? planned[k] : null, target[k]);
  const out = { kcal: f('kcal'), protein: f('protein'), carbs: f('carbs'), fat: f('fat') };
  return { ...out, allFit: Object.values(out).every((x) => x.kind === 'fits') };
}

/** The day total chip: one number for kcal against that day's target. */
export function dayFit(day: PlanDay, target: PlanMacros | null): Fit {
  const t = planDayTotals(day);
  return fitCheck(t ? t.kcal : null, target ? target.kcal : null);
}

// ---- validation ------------------------------------------------------------------------------------------------------

export type MealPlanDraft = { name: string; note?: string | null; cycleWeeks: number; items: readonly PlanItem[] };
export type MealPlanValidation = { errors: string[]; warnings: string[] };
export type ValidateOptions = {
  /** Each ISO weekday (1-7) target, e.g. from dayTargets; the plan is compared per weekday, per cycle week. */
  dayTargets?: Partial<Record<number, PlanMacros>>;
  /** The client's minimum kcal; a planned day below it only warns ("Below minimum"), it never blocks. */
  minKcal?: number | null;
};

export function validateMealPlan(plan: MealPlanDraft, opts: ValidateOptions = {}): MealPlanValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const L = MEAL_PLAN_LIMITS;
  const name = plan.name.trim();
  if (name.length < 1 || name.length > L.nameMax) errors.push(`Name must be 1 to ${L.nameMax} characters.`);
  if ((plan.note ?? '').length > L.noteMax) errors.push(`Note must be at most ${L.noteMax} characters.`);
  for (const text of [name, plan.note ?? '', ...plan.items.map((i) => i.name)]) {
    const w = findBannedWord(text);
    if (w) {
      errors.push(`Please reword "${w}".`);
      break;
    }
  }
  if (!Number.isInteger(plan.cycleWeeks) || plan.cycleWeeks < 1 || plan.cycleWeeks > L.maxCycleWeeks)
    errors.push(`A plan repeats every 1 to ${L.maxCycleWeeks} weeks.`);
  if (plan.items.length > L.maxItemsPerVersion) errors.push(`A plan has at most ${L.maxItemsPerVersion} items.`);

  const perDay = new Map<string, PlanItem[]>();
  const choices = new Map<string, number>();
  let badItem = false;
  for (const i of plan.items) {
    const valid =
      Number.isInteger(i.week) && i.week >= 1 && i.week <= Math.max(1, plan.cycleWeeks) &&
      Number.isInteger(i.day) && i.day >= 1 && i.day <= 7 &&
      (MEAL_PLAN_SLOTS as readonly string[]).includes(i.slot) &&
      Number.isInteger(i.position) && i.position >= 0 && i.position <= L.maxPosition &&
      [i.kcal, i.protein, i.carbs, i.fat].every((n) => Number.isFinite(n) && n >= 0) &&
      i.name.trim().length > 0;
    if (!valid) {
      badItem = true;
      continue;
    }
    const dk = `${i.week}-${i.day}`;
    perDay.set(dk, [...(perDay.get(dk) ?? []), i]);
    if (i.altGroup != null) {
      const ck = `${dk}-${i.slot}-${i.altGroup}`;
      choices.set(ck, (choices.get(ck) ?? 0) + 1);
    }
  }
  if (badItem) errors.push('Every item needs a name, a valid day, meal and amounts.');
  if ([...perDay.values()].some((v) => v.length > L.maxItemsPerDay)) errors.push(`A day has at most ${L.maxItemsPerDay} items.`);
  if ([...choices.values()].some((n) => n > L.maxChoices)) errors.push(`Offer at most ${L.maxChoices} choices in one meal.`);

  // A day with no items is a free day, never an error or a warning.
  for (const [dk, items] of perDay) {
    const [week, day] = dk.split('-').map(Number) as [number, number];
    const total = sumMacros(countedItems(items));
    const label = `Week ${week}, day ${day}`;
    if (opts.minKcal != null && total.kcal < opts.minKcal) warnings.push(`${label}: Below minimum (${total.kcal} of ${opts.minKcal} kcal).`);
    const target = opts.dayTargets?.[day];
    if (target) {
      const fit = fitCheck(total.kcal, target.kcal);
      if (fit.kind === 'under' || fit.kind === 'over') warnings.push(`${label}: ${fit.pct}% ${fit.kind} the day's target.`);
    }
  }
  return { errors, warnings };
}

// ---- planned vs eaten ------------------------------------------------------------------------------------------------

export type PlanSlotState = 'as_planned' | 'swapped' | 'other' | 'not_logged' | 'free';
export type EatenMeal = PlanMacros & { eatenAt: string; planItemId?: string | null };
export type SlotComparison = { slot: MealPlanSlot; state: PlanSlotState; planned: PlanMacros | null; eaten: PlanMacros | null };
export type DayComparison = {
  date: IsoDate;
  slots: SlotComparison[];
  planned: PlanMacros | null;
  /** Null when nothing was logged ("Not logged", never 0 kcal). */
  eaten: PlanMacros | null;
};

/** Per slot: `as_planned` (logged one of the slot's planned items), `swapped` (logged another meal from the same plan),
 *  `other` (logged something else), `not_logged`, or `free` (nothing planned). `planItemIds` = every item id of the
 *  assigned plan version; a meal's slot comes from its time. */
export function plannedVsEaten(
  day: PlanDay,
  meals: readonly EatenMeal[],
  planItemIds: ReadonlySet<string>,
  timeZone?: string,
): DayComparison {
  const bySlot = new Map<MealPlanSlot, EatenMeal[]>();
  for (const m of meals) {
    const s = mealTypeForTime(m.eatenAt, timeZone);
    bySlot.set(s, [...(bySlot.get(s) ?? []), m]);
  }
  const slots = day.slots.map((s): SlotComparison => {
    const eatenMeals = bySlot.get(s.slot) ?? [];
    const eaten = eatenMeals.length ? sumMacros(eatenMeals) : null;
    if (s.items.length === 0) return { slot: s.slot, state: 'free', planned: null, eaten };
    const ids = new Set(s.items.map((i) => i.id));
    const state: PlanSlotState = eatenMeals.some((m) => m.planItemId && ids.has(m.planItemId))
      ? 'as_planned'
      : eatenMeals.some((m) => m.planItemId && planItemIds.has(m.planItemId))
        ? 'swapped'
        : eatenMeals.length
          ? 'other'
          : 'not_logged';
    return { slot: s.slot, state, planned: planSlotTotals(s), eaten };
  });
  return { date: day.date, slots, planned: planDayTotals(day), eaten: meals.length ? sumMacros(meals) : null };
}

export type Adherence = {
  plannedSlots: number;
  asPlanned: number;
  swapped: number;
  other: number;
  notLogged: number;
  /** Share of planned slots logged from the plan (as planned or swapped within it), 0-1; null with no planned slots. */
  followedShare: number | null;
  /** Share of planned slots logged exactly as planned, 0-1. */
  asPlannedShare: number | null;
};

/** Counts over planned slots only; free slots are left out. Not-logged slots count in `notLogged`, not as a failure. */
export function planAdherence(days: readonly DayComparison[]): Adherence {
  const c = { asPlanned: 0, swapped: 0, other: 0, notLogged: 0 };
  for (const d of days)
    for (const s of d.slots) {
      if (s.state === 'as_planned') c.asPlanned++;
      else if (s.state === 'swapped') c.swapped++;
      else if (s.state === 'other') c.other++;
      else if (s.state === 'not_logged') c.notLogged++;
    }
  const plannedSlots = c.asPlanned + c.swapped + c.other + c.notLogged;
  const share = (n: number) => (plannedSlots ? n / plannedSlots : null);
  return { plannedSlots, ...c, followedShare: share(c.asPlanned + c.swapped), asPlannedShare: share(c.asPlanned) };
}

// ---- recipe-book picks -----------------------------------------------------------------------------------------------

/** A "Client picks from recipe book" slot: the client's picks must land within 10% of the slot's budget. */
export function pickFit(budget: PlanMacros, picks: readonly PlanMacros[]): MacroFit {
  return macroFit(picks.length ? sumMacros(picks) : null, budget);
}

/** The same check for the day: fixed items + all pick budgets are the day target; fixed items + picks the day eaten. */
export function dayPickFit(dayTarget: PlanMacros, fixed: readonly PlanMacros[], picks: readonly PlanMacros[]): MacroFit {
  return macroFit(sumMacros([...fixed, ...picks]), dayTarget);
}

const worstMiss = (v: PlanMacros, b: PlanMacros) =>
  Math.max(...(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (b[k] > 0 ? Math.abs(v[k] - b[k]) / b[k] : 0)));

/** A recipe that brings the picks closer to the budget than they are now (smallest worst-case miss), or null. */
export function closerRecipe<T extends PlanMacros>(budget: PlanMacros, picks: readonly PlanMacros[], candidates: readonly T[]): T | null {
  const now = worstMiss(sumMacros(picks), budget);
  let best: T | null = null;
  let bestMiss = now;
  for (const c of candidates) {
    const miss = worstMiss(sumMacros([...picks, c]), budget);
    if (miss < bestMiss - 1e-9) {
      best = c;
      bestMiss = miss;
    }
  }
  return best;
}

// ---- wording ---------------------------------------------------------------------------------------------------------

export const MEAL_PLAN_TEXT = {
  planned: 'Planned',
  eaten: 'Eaten',
  asPlanned: 'As planned',
  swapped: 'Swapped within plan',
  other: 'Something else',
  notLogged: 'Not logged',
  freeDay: 'Free day',
  logThis: 'Log this',
  logSomethingElse: 'Log something else',
  belowMinimum: 'Below minimum',
  readOnly: 'Your coach set this plan. Want a change? Message your coach',
} as const;

export const SLOT_STATE_LABELS: Record<PlanSlotState, string> = {
  as_planned: MEAL_PLAN_TEXT.asPlanned,
  swapped: MEAL_PLAN_TEXT.swapped,
  other: MEAL_PLAN_TEXT.other,
  not_logged: MEAL_PLAN_TEXT.notLogged,
  free: MEAL_PLAN_TEXT.freeDay,
};

export type FitChip = { icon: 'tick' | 'down' | 'up' | 'dash'; text: string; label: string };
/** The number + chip with no words (tick, arrow + %, dash); `label` is for screen readers and hover. */
export function fitChip(fit: Fit): FitChip {
  switch (fit.kind) {
    case 'fits':
      return { icon: 'tick', text: '', label: 'Fits your target' };
    case 'under':
      return { icon: 'down', text: `${fit.pct}%`, label: `${fit.pct}% below your target` };
    case 'over':
      return { icon: 'up', text: `${fit.pct}%`, label: `${fit.pct}% above your target` };
    case 'free':
      return { icon: 'dash', text: '', label: MEAL_PLAN_TEXT.freeDay };
  }
}

/** "Next: Lunch, Chicken rice bowl" for the Today line, or null when nothing is left to plan today. */
export function nextPlannedLine(day: PlanDay, loggedSlots: ReadonlySet<MealPlanSlot>): string | null {
  for (const s of day.slots) {
    const first = s.items[0];
    if (first && !loggedSlots.has(s.slot)) return `Next: ${s.slot}, ${first.name}`;
  }
  return null;
}

/** Dates of the Monday-first week holding `date` (for the planned-vs-eaten week grid). */
export function planWeekDates(date: IsoDate): IsoDate[] {
  const m = startOfWeek(date);
  return [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(m, n));
}

/** How a swap option compares with the planned meal, in plain words: "About the same" or "+60 kcal" (no colour, no warning). */
export function swapCompareChip(plannedKcal: number, optionKcal: number): string {
  const diff = optionKcal - plannedKcal;
  if (Math.abs(diff) < 50) return 'About the same';
  const rounded = Math.round(Math.abs(diff) / 10) * 10;
  return `${diff > 0 ? '+' : '-'}${rounded} kcal`;
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * "Cook once · also Tue lunch" for a planned meal that appears on other days of the same days list (same name and
 * calories = the same recipe). At most two are named, the rest counted. Null when it appears once. Nothing is stored.
 */
export function cookOnceNote(days: readonly PlanDay[], date: IsoDate, slot: MealPlanSlot, item: { name: string; kcal: number }): string | null {
  const key = `${item.name.trim().toLowerCase()}|${Math.round(item.kcal)}`;
  const others: string[] = [];
  for (const d of days) {
    if (d.date === date) continue;
    for (const s of d.slots) {
      if (s.items.some((i) => `${i.name.trim().toLowerCase()}|${Math.round(i.kcal)}` === key)) {
        others.push(`${WEEKDAY_SHORT[isoWeekday(d.date) - 1] ?? ''} ${s.slot.toLowerCase()}`.trim());
      }
    }
  }
  if (others.length === 0) return null;
  const shown = others.slice(0, 2).join(', ');
  const more = others.length - 2;
  return `Cook once · also ${shown}${more > 0 ? ` and ${more} more` : ''}`;
}
