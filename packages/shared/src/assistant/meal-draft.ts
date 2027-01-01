// Sova's draft meal plan: pure functions, no model and no database. The model names dishes and a calorie number; here
// they are matched to the coach's own recipes and the food database, laid over the repeating weeks, portioned, checked
// against what must be left out and added up. Every number the coach reads comes from these sums.

import { addDays, diffDays, isoWeekday, type IsoDate } from '../dates/dates';
import { findBannedWord } from '../food/day-feedback';
import { MEAL_PLAN_LIMITS, MEAL_PLAN_SLOTS, sumMacros, type MealPlanSlot, type PlanMacros } from '../food/meal-plan';
import { clientFloorKcal } from '../food/week-view';
import { normalizeSearchText } from '../search/smart-search';
import type { BuildMealPlanArgs, EditMealPlanArgs, MealDishArgs } from './meal-args';
import { checkAll, leaveOuts, type LeaveOut, type LeaveOutCheck, type MealIngredient } from './meal-leave-out';
import { draftMonthName } from './workout-draft';

/** One dish to choose: a coach recipe (one serving) or a food in its usual serving. Numbers are for one portion. */
export type MealSource = PlanMacros & {
  kind: 'recipe' | 'food';
  /** The recipe or food. */
  id: string;
  versionId: string;
  name: string;
  serving: string;
  /** Meals the coach filed the recipe under; empty: any. */
  slots: readonly MealPlanSlot[];
  ingredients: readonly MealIngredient[] | null;
};
export type MealItem = { week: number; day: number; slot: MealPlanSlot; source: MealSource; quantity: number; fixed: boolean };
export type MealDraft = {
  name: string;
  note: string;
  cycleWeeks: number;
  mealsPerDay: number;
  /** What the coach asked for; what the plan gives is worked out from the items. */
  calories: number;
  protein: number | null;
  leaveOut: readonly string[];
  items: readonly MealItem[];
};
export type MealProblem = { ok: false; problems: string[] };
export type MealDraftResult = { ok: true; draft: MealDraft } | MealProblem | { ok: false; noRecipes: true; problems: string[] };

const SHARE: Record<MealPlanSlot, number> = { Breakfast: 0.25, Lunch: 0.3, Dinner: 0.35, Snack: 0.1 };
const POOL_MAX = 10;
export const mealSlots = (perDay: number): readonly MealPlanSlot[] => MEAL_PLAN_SLOTS.filter((s) => perDay > 3 || s !== 'Snack');
const same = (a: string, b: string) => normalizeSearchText(a) === normalizeSearchText(b);
const sourceKey = (s: MealSource) => `${s.kind}:${s.id}`;
const suits = (s: MealSource, slot: MealPlanSlot) => s.slots.includes(slot) || (slot !== 'Snack' && slot !== 'Breakfast' && (s.slots.length === 0 || s.slots.includes('Lunch') || s.slots.includes('Dinner')));

export function itemMacros(i: Pick<MealItem, 'source' | 'quantity'>): PlanMacros {
  const r1 = (n: number) => Math.round(n * i.quantity * 10) / 10;
  return { kcal: Math.round(i.source.kcal * i.quantity), protein: r1(i.source.protein), carbs: r1(i.source.carbs), fat: r1(i.source.fat) };
}
export const draftDayItems = (d: MealDraft, week: number, day: number): MealItem[] =>
  MEAL_PLAN_SLOTS.flatMap((slot) => d.items.filter((i) => i.week === week && i.day === day && i.slot === slot));
export const draftDayTotals = (d: MealDraft, week: number, day: number): PlanMacros => sumMacros(draftDayItems(d, week, day).map(itemMacros));

export type MealDayTotal = { week: number; day: number; kcal: number };
export function draftDayList(d: MealDraft): MealDayTotal[] {
  return Array.from({ length: d.cycleWeeks * 7 }, (_, i) => {
    const week = Math.floor(i / 7) + 1;
    const day = (i % 7) + 1;
    return { week, day, kcal: draftDayTotals(d, week, day).kcal };
  });
}
/** The real average over every day of every week. */
export function draftAverage(d: MealDraft): PlanMacros {
  const all = sumMacros(d.items.map(itemMacros));
  const n = d.cycleWeeks * 7;
  return { kcal: Math.round(all.kcal / n), protein: Math.round(all.protein / n), carbs: Math.round(all.carbs / n), fat: Math.round(all.fat / n) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Portions

const STEPS = [0.5, 1, 1.5, 2, 2.5, 3];

/** Portions for one day, in halves, as close to the calories as they get while staying near one portion each. */
function portionDay(items: readonly MealItem[], calories: number, protein: number | null): MealItem[] {
  let best: { cost: number; qty: number[] } | null = null;
  const walk = (i: number, kcal: number, prot: number, off: number, qty: number[]) => {
    if (i === items.length) {
      const short = protein === null ? 0 : Math.max(0, protein - prot) / protein;
      const cost = (Math.abs(kcal - calories) / calories) * 10 + short * 3 + off * 0.15;
      if (!best || cost < best.cost) best = { cost, qty: [...qty] };
      return;
    }
    const it = items[i]!;
    for (const q of it.fixed ? [it.quantity] : STEPS) {
      qty.push(q);
      walk(i + 1, kcal + it.source.kcal * q, prot + it.source.protein * q, off + (it.fixed ? 0 : Math.abs(q - 1)), qty);
      qty.pop();
    }
  };
  walk(0, 0, 0, 0, []);
  const qty = (best as { qty: number[] } | null)?.qty ?? [];
  return items.map((it, i) => ({ ...it, quantity: qty[i] ?? it.quantity }));
}

const portionAll = (d: MealDraft): MealDraft => ({
  ...d,
  items: draftDayList({ ...d, items: [] }).flatMap(({ week, day }) => portionDay(draftDayItems(d, week, day), d.calories, d.protein)),
});

// ---------------------------------------------------------------------------------------------------------------------
// Dishes

export type MealMatch = { source: MealSource } | { suggestions: string[] };
/** The dish with this name, or the closest names to offer. */
export function findDish(name: string, all: readonly MealSource[]): MealMatch {
  const exact = all.find((s) => same(s.name, name));
  if (exact) return { source: exact };
  return { suggestions: searchDishes(name, all, 3).map((s) => s.name) };
}
/** The draft's dish the coach means by a name or a part of it ("the salmon"), in the meals given; null when unclear. */
export function draftDish(name: string, items: readonly MealItem[]): string | null {
  const all = [...new Map(items.map((i) => [sourceKey(i.source), i.source])).values()];
  const m = findDish(name, all);
  if ('source' in m) return m.source.name;
  const words = normalizeSearchText(name).split(' ').filter((w) => w && !['the', 'a', 'an', 'and', 'with'].includes(w));
  const hits = words.length === 0 ? [] : all.filter((s) => words.every((w) => ` ${normalizeSearchText(s.name)}`.includes(` ${w}`)));
  return hits.length === 1 ? hits[0]!.name : null;
}
export function searchDishes(query: string, all: readonly MealSource[], limit: number): MealSource[] {
  const want = normalizeSearchText(query).split(' ').filter(Boolean);
  const hits = (s: MealSource) => want.filter((w) => ` ${normalizeSearchText(s.name)}`.includes(` ${w}`)).length;
  return all
    .map((s) => ({ s, n: hits(s) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.s.name.localeCompare(b.s.name))
    .slice(0, limit)
    .map((x) => x.s);
}

/** Recipes for a meal that leave everything out for certain, the ones nearest this meal's share of the day first. */
export function fittingRecipes(library: readonly MealSource[], slot: MealPlanSlot, calories: number, outs: readonly LeaveOut[]): MealSource[] {
  const want = calories * SHARE[slot];
  return library
    .filter((s) => s.kind === 'recipe' && s.kcal > 0 && suits(s, slot) && checkAll(s, outs).state === 'clear')
    .sort((a, b) => Number(b.slots.includes(slot)) - Number(a.slots.includes(slot)) || Math.abs(a.kcal - want) - Math.abs(b.kcal - want) || a.name.localeCompare(b.name));
}

/** `portions` null: the code chooses. */
type PoolDish = { source: MealSource; portions: number | null };
type Pools = Map<MealPlanSlot, readonly PoolDish[]>;
const open = (sources: readonly MealSource[]): PoolDish[] => sources.map((source) => ({ source, portions: null }));
/** Lays the dishes over the weeks in turn: no dish twice on one day while there is another, and the weeks differ. */
function layOut(pools: Pools, cycleWeeks: number, pinned: readonly MealItem[]): MealItem[] {
  const out: MealItem[] = [];
  for (let d = 0; d < cycleWeeks * 7; d++) {
    const week = Math.floor(d / 7) + 1;
    const day = (d % 7) + 1;
    const today: MealItem[] = pinned.filter((p) => p.week === week && p.day === day);
    for (const [slot, pool] of pools) {
      if (today.some((t) => t.slot === slot) || pool.length === 0) continue;
      const at = d + (pool.length % 7 === 0 ? week - 1 : 0) + (slot === 'Dinner' ? 1 : 0);
      const turn = pool.map((_, k) => pool[(at + k) % pool.length]!);
      const dish = turn.find((p) => !today.some((t) => sourceKey(t.source) === sourceKey(p.source))) ?? turn[0]!;
      today.push({ week, day, slot, source: dish.source, quantity: dish.portions ?? 1, fixed: dish.portions !== null });
    }
    out.push(...today);
  }
  return out;
}

const textProblems = (a: { name?: string | undefined; note?: string | undefined }): string[] =>
  [a.name, a.note].flatMap((t) => {
    const bad = t ? findBannedWord(t) : null;
    return bad ? [`do not use the word "${bad}" in the name or note`] : [];
  });
const dishProblem = (name: string, suggestions: string[]) => `no dish called ${name}${suggestions.length ? `; closest: ${suggestions.join(', ')}` : '; use find_meals or find_foods'}`;

/** The dishes as pools and pinned places. A dish that certainly has something the coach left out is refused. */
function placeDishes(dishes: readonly MealDishArgs[], all: readonly MealSource[], outs: readonly LeaveOut[], weeks: number): { pools: Pools; pinned: MealItem[]; problems: string[] } {
  const pools = new Map<MealPlanSlot, PoolDish[]>();
  const pinned: MealItem[] = [];
  const problems: string[] = [];
  for (const d of dishes) {
    const m = findDish(d.name, all);
    if (!('source' in m)) {
      problems.push(dishProblem(d.name, m.suggestions));
      continue;
    }
    const c = checkAll(m.source, outs);
    if (c.state === 'has') {
      problems.push(`${m.source.name} has ${c.label}; choose another dish`);
      continue;
    }
    if (d.week !== undefined && d.week > weeks) {
      problems.push(`${d.name}: there are only ${weeks} weeks`);
      continue;
    }
    if (d.day === undefined && d.week === undefined) {
      pools.set(d.meal, [...(pools.get(d.meal) ?? []), { source: m.source, portions: d.portions ?? null }]);
      continue;
    }
    for (let week = d.week ?? 1; week <= (d.week ?? weeks); week++)
      for (let day = d.day ?? 1; day <= (d.day ?? 7); day++)
        if (!pinned.some((p) => p.week === week && p.day === day && p.slot === d.meal)) pinned.push({ week, day, slot: d.meal, source: m.source, quantity: d.portions ?? 1, fixed: d.portions !== undefined });
  }
  return { pools, pinned, problems };
}

/** `all`: the coach's recipes and any foods looked up. `saved`: clients' own notes; only used to choose, never named. */
export function buildMealDraft(a: BuildMealPlanArgs, all: readonly MealSource[], saved: readonly LeaveOut[] = []): MealDraftResult {
  const outs = leaveOuts(a.leave_out ?? []);
  const slots = mealSlots(a.meals_per_day);
  const dishes = a.dishes ?? [];
  const { pools: named, pinned, problems } = placeDishes(dishes, all, outs, a.repeats_weeks);
  problems.push(...textProblems(a));
  if (dishes.some((d) => d.meal === 'Snack') && a.meals_per_day === 3) problems.push('there is a snack dish but meals_per_day is 3; use 4');
  if (problems.length > 0) return { ok: false, problems: problems.slice(0, 6) };

  const pools: Pools = new Map();
  const empty: MealPlanSlot[] = [];
  for (const slot of slots) {
    const pool = named.get(slot) ?? open(fittingRecipes(all, slot, a.calories, [...outs, ...saved]).slice(0, POOL_MAX));
    const covered = pinned.filter((p) => p.slot === slot).length === a.repeats_weeks * 7;
    if (pool.length === 0 && !covered) empty.push(slot);
    pools.set(slot, pool);
  }
  if (empty.length > 0) {
    const text = [`no recipe of the coach fits for ${empty.join(', ').toLowerCase()}; look up foods with find_foods and name them in dishes`];
    return empty.length === slots.length ? { ok: false, noRecipes: true, problems: text } : { ok: false, problems: text };
  }
  const draft: MealDraft = {
    name: a.name,
    note: a.note ?? '',
    cycleWeeks: a.repeats_weeks,
    mealsPerDay: a.meals_per_day,
    calories: a.calories,
    protein: a.protein_g ?? null,
    leaveOut: a.leave_out ?? [],
    items: layOut(pools, a.repeats_weeks, pinned),
  };
  return { ok: true, draft: portionAll(draft) };
}

const poolsOf = (items: readonly MealItem[], slots: readonly MealPlanSlot[]): Pools =>
  new Map(slots.map((slot) => [slot, [...new Map(items.filter((i) => i.slot === slot).map((i) => [sourceKey(i.source), { source: i.source, portions: i.fixed ? i.quantity : null }])).values()]]));

/** Changes the draft; everything not named stays. */
export function editMealDraft(d: MealDraft, a: EditMealPlanArgs, all: readonly MealSource[], saved: readonly LeaveOut[] = []): MealDraftResult {
  const problems = textProblems(a);
  const allowed = new Set(leaveOuts(a.allow_again ?? []).map((l) => l.label));
  const kept = d.leaveOut.filter((l) => !leaveOuts([l]).every((x) => allowed.has(x.label)));
  const leaveOut = [...new Set([...kept, ...(a.leave_out ?? [])])];
  const outs = leaveOuts(leaveOut);
  const next: MealDraft = {
    ...d,
    name: a.name ?? d.name,
    note: a.note ?? d.note,
    calories: a.calories ?? d.calories,
    protein: a.protein_g ?? d.protein,
    cycleWeeks: a.repeats_weeks ?? d.cycleWeeks,
    mealsPerDay: a.meals_per_day ?? d.mealsPerDay,
    leaveOut,
  };
  const fits = (slot: MealPlanSlot) => fittingRecipes(all, slot, next.calories, [...outs, ...saved]);
  const slots = mealSlots(next.mealsPerDay);
  let items = d.items.filter((i) => slots.includes(i.slot));
  const touched = new Set<string>();

  for (const c of a.changes ?? []) {
    const hit = (i: MealItem) =>
      (!c.meal || i.slot === c.meal) && (c.week === undefined || i.week === c.week) && (c.day === undefined || i.day === c.day) && (!c.replace || same(i.source.name, c.replace));
    const hits = items.filter(hit);
    if (hits.length === 0) {
      problems.push(`nothing in the draft matches ${c.replace ?? c.meal?.toLowerCase() ?? 'that day'}`);
      continue;
    }
    let source: MealSource | null = null;
    if (c.name) {
      const m = findDish(c.name, all);
      if (!('source' in m)) {
        problems.push(dishProblem(c.name, m.suggestions));
        continue;
      }
      const check = checkAll(m.source, outs);
      if (check.state === 'has') {
        problems.push(`${m.source.name} has ${check.label}; choose another dish`);
        continue;
      }
      source = m.source;
      if (new Set(hits.map((i) => i.slot)).size > 1 && !c.replace) {
        problems.push(`say which meal ${c.name} is for`);
        continue;
      }
    }
    for (const i of hits) touched.add(`${i.week}-${i.day}`);
    items = items.map((i) => (hits.includes(i) ? { ...i, source: source ?? i.source, quantity: c.portions ?? 1, fixed: c.portions !== undefined } : i));
  }
  if (problems.length > 0) return { ok: false, problems: problems.slice(0, 6) };

  // Dishes that no longer fit what is left out are replaced by ones that do.
  const empty = new Set<MealPlanSlot>();
  const turn = new Map<MealPlanSlot, number>();
  items = items.map((i) => {
    if (checkAll(i.source, outs).state !== 'has') return i;
    const pool = fits(i.slot);
    if (pool.length === 0) {
      empty.add(i.slot);
      return i;
    }
    const n = turn.get(i.slot) ?? 0;
    turn.set(i.slot, n + 1);
    touched.add(`${i.week}-${i.day}`);
    return { ...i, source: pool[n % pool.length]!, quantity: 1, fixed: false };
  });

  const relay = next.cycleWeeks !== d.cycleWeeks || next.mealsPerDay > d.mealsPerDay;
  if (relay) {
    const pools = poolsOf(items, slots);
    for (const slot of slots) if ((pools.get(slot) ?? []).length === 0) pools.set(slot, open(fits(slot).slice(0, POOL_MAX)));
    for (const [slot, pool] of pools) if (pool.length === 0) empty.add(slot);
    // The weeks that stay keep their dishes; only new weeks and new meals are filled.
    const keep = items.filter((i) => i.week <= next.cycleWeeks);
    items = layOut(pools, next.cycleWeeks, keep);
  }
  if (empty.size > 0) return { ok: false, problems: [`no recipe of the coach fits for ${[...empty].join(', ').toLowerCase()}; look up foods with find_foods and name them in changes`] };

  const draft = { ...next, items };
  const everyDay = relay || next.calories !== d.calories || next.protein !== d.protein || next.mealsPerDay !== d.mealsPerDay;
  if (everyDay) return { ok: true, draft: portionAll(draft) };
  return {
    ok: true,
    draft: { ...draft, items: draftDayList({ ...draft, items: [] }).flatMap(({ week, day }) => (touched.has(`${week}-${day}`) ? portionDay(draftDayItems(draft, week, day), draft.calories, draft.protein) : draftDayItems(draft, week, day))) },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The coach's own taps

export type MealPlace = { week: number; day: number; slot: MealPlanSlot };
export type SwapChoice = { source: MealSource; quantity: number; kcal: number; dayKcal: number };
const at = (p: MealPlace) => (i: MealItem) => i.week === p.week && i.day === p.day && i.slot === p.slot;

/** A dish in one place, in the portion that keeps the day closest to what was asked. */
export function mealSwapChoice(d: MealDraft, place: MealPlace, source: MealSource): SwapChoice {
  const rest = draftDayTotals({ ...d, items: d.items.filter((i) => !at(place)(i)) }, place.week, place.day).kcal;
  const off = (q: number) => Math.abs(rest + source.kcal * q - d.calories) / d.calories + Math.abs(q - 1) * 0.05;
  const quantity = STEPS.reduce((b, q) => (off(q) < off(b) ? q : b), 1);
  const kcal = itemMacros({ source, quantity }).kcal;
  return { source, quantity, kcal, dayKcal: rest + kcal };
}
/** Up to three other recipes for one place that fit everything left out, nearest to the day's calories first. */
export function mealSwapChoices(d: MealDraft, place: MealPlace, library: readonly MealSource[], saved: readonly LeaveOut[] = []): SwapChoice[] {
  const now = d.items.find(at(place));
  const day = draftDayItems(d, place.week, place.day).map((i) => sourceKey(i.source));
  return fittingRecipes(library, place.slot, d.calories, [...leaveOuts(d.leaveOut), ...saved])
    .filter((s) => (!now || sourceKey(s) !== sourceKey(now.source)) && !day.includes(sourceKey(s)))
    .map((s) => mealSwapChoice(d, place, s))
    .sort((a, b) => Math.abs(a.dayKcal - d.calories) - Math.abs(b.dayKcal - d.calories))
    .slice(0, 3);
}
export function swapMeal(d: MealDraft, place: MealPlace, c: Pick<SwapChoice, 'source' | 'quantity'>): MealDraft {
  const item: MealItem = { ...place, source: c.source, quantity: c.quantity, fixed: false };
  return { ...d, items: d.items.some(at(place)) ? d.items.map((i) => (at(place)(i) ? item : i)) : [...d.items, item] };
}

export type MealFlag = { source: MealSource; check: Exclude<LeaveOutCheck, { state: 'clear' }> };
/** Dishes in the draft that have, or may have, something to leave out: shown before the plan can be assigned. */
export function mealFlags(d: MealDraft, saved: readonly LeaveOut[] = []): MealFlag[] {
  const outs = [...leaveOuts(d.leaveOut), ...saved];
  const sources = new Map(d.items.map((i) => [sourceKey(i.source), i.source]));
  return [...sources.values()].flatMap((source) => {
    const check = checkAll(source, outs);
    return check.state === 'clear' ? [] : [{ source, check }];
  });
}
/** "Leave them out": every flagged dish replaced by one that fits, or the meals for which nothing does. */
export function dropFlagged(d: MealDraft, library: readonly MealSource[], saved: readonly LeaveOut[] = []): { draft: MealDraft; short: { slot: MealPlanSlot; only: MealSource | null }[] } {
  const bad = new Set(mealFlags(d, saved).map((f) => sourceKey(f.source)));
  const pools = new Map(mealSlots(d.mealsPerDay).map((s) => [s, fittingRecipes(library, s, d.calories, [...leaveOuts(d.leaveOut), ...saved])] as const));
  let draft = d;
  const short = new Map<MealPlanSlot, MealSource | null>();
  let n = 0;
  for (const i of d.items) {
    if (!bad.has(sourceKey(i.source))) continue;
    const pool = pools.get(i.slot) ?? [];
    if (pool.length < 2) short.set(i.slot, pool[0] ?? null);
    if (pool.length > 0) draft = swapMeal(draft, i, mealSwapChoice(draft, i, pool[n++ % pool.length]!));
  }
  return { draft, short: [...short].map(([slot, only]) => ({ slot, only })) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Very low calories

export type LowCalories = { average: number; lowest: MealDayTotal; floor: number; clientId: string; averageLow: boolean };
/** The draft against each client's lowest recommended calories: the average and every single day. Null: fine. */
export function lowCalories(d: MealDraft, clients: readonly { id: string; minCalories: number | null }[]): LowCalories | null {
  const days = draftDayList(d);
  const average = draftAverage(d).kcal;
  const lowest = days.reduce((a, b) => (b.kcal < a.kcal ? b : a));
  const worst = clients.map((c) => ({ id: c.id, floor: clientFloorKcal(c.minCalories) })).sort((a, b) => b.floor - a.floor)[0];
  if (!worst || (average >= worst.floor && lowest.kcal >= worst.floor)) return null;
  return { average, lowest, floor: worst.floor, clientId: worst.id, averageLow: average < worst.floor };
}

// ---------------------------------------------------------------------------------------------------------------------
// Dates and what changes for the client

export const mealPlanEnd = (start: IsoDate, weeks: number): IsoDate => addDays(start, weeks * 7 - 1);
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekdayShort = (d: IsoDate) => SHORT_DAYS[isoWeekday(d) - 1]!;
/** "4 January". */
export const mealDate = (d: IsoDate): string => `${Number(d.slice(8))} ${draftMonthName(d)}`;
/** "Mon 4 to Sun 31 January", "Mon 18 January to Sun 14 February". */
export function mealRange(start: IsoDate, end: IsoDate): string {
  const from = start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(8))}` : mealDate(start);
  return `${weekdayShort(start)} ${from} to ${weekdayShort(end)} ${mealDate(end)}`;
}

export type MealRun = { assignmentId: string; planId: string; name: string; startsOn: IsoDate; endsOn: IsoDate };
const real = (r: MealRun) => r.endsOn >= r.startsOn;
const byStart = (a: MealRun, b: MealRun) => a.startsOn.localeCompare(b.startsOn);
/** What a new plan from `start` to `end` does to the client's plans (assign_meal_plan ends every overlapping one). */
export function mealPlanEffect(runs: readonly MealRun[], start: IsoDate, end: IsoDate): { replaces: MealRun | null; neverStarts: MealRun[]; next: MealRun | null } {
  const sorted = runs.filter(real).sort(byStart);
  const overlaps = sorted.filter((r) => r.startsOn <= end && r.endsOn >= start);
  return {
    replaces: overlaps.find((r) => r.startsOn < start) ?? null,
    neverStarts: overlaps.filter((r) => r.startsOn >= start),
    next: sorted.find((r) => r.startsOn > end) ?? null,
  };
}
/** The plan the client is on today, or else the next one to start. */
export function runningPlan(runs: readonly MealRun[], today: IsoDate): MealRun | null {
  const sorted = runs.filter(real).sort(byStart);
  return sorted.find((r) => r.startsOn <= today && r.endsOn >= today) ?? sorted.find((r) => r.startsOn > today) ?? null;
}
/** Whole weeks from `start` whose last day is on or after `day`; the lengths a plan can have. */
export const weeksUntil = (start: IsoDate, day: IsoDate): number => Math.min(MEAL_PLAN_LIMITS.maxAssignmentWeeks, Math.max(1, Math.ceil((diffDays(start, day) + 1) / 7)));

// ---------------------------------------------------------------------------------------------------------------------
// Out of the draft

/**
 * The draft as the model reads it: only what the coach said. The app picks dishes around the client's saved food notes,
 * so no dish, day, portion or average goes back: any of them could tell what those notes say.
 */
export function mealDraftForModel(d: MealDraft): Record<string, unknown> {
  return {
    name: d.name,
    ...(d.note ? { note: d.note } : {}),
    repeats_weeks: d.cycleWeeks,
    meals: mealSlots(d.mealsPerDay).join(' / ').toLowerCase(),
    ...(d.leaveOut.length ? { leaves_out: d.leaveOut } : {}),
    dishes: 'On the card shown to the coach.',
  };
}

/** The `p_plan` of save_meal_plan: references and portions only; the server reads and adds up its own numbers. */
export function mealPlanPayload(d: MealDraft, workspaceId: string, planId: string): Record<string, unknown> {
  return {
    workspace_id: workspaceId,
    id: planId,
    name: d.name,
    note: d.note,
    cycle_weeks: d.cycleWeeks,
    items: d.items.map((i) => ({
      kind: i.source.kind,
      week: i.week,
      day: i.day,
      slot: i.slot,
      position: 0,
      alt_group: null,
      ...(i.source.kind === 'food' ? { food_version_id: i.source.versionId } : { recipe_version_id: i.source.versionId }),
      serving_label: i.source.serving,
      quantity: i.quantity,
    })),
  };
}
