// Meal search, "Log again in one tap" and the coach meal filter chips
// (docs/superpowers/specs/2026-11-09-food-and-coach-meals-design.md, decisions 1-3 and 10).

import { addDays, diffDays, type IsoDate } from '../dates/dates';
import { buildSmartIndex, normalizeSearchText, smartMatch } from '../search/smart-search';
import { compactMacroLine } from './coach-meals';
import { hasAnyMacro, MACRO_KEYS, shortDayLabel, type LabelFields, type MealMacros } from './food';
import { laterOf } from './hidden-items';
import { NUMBER_PICK_TESTS } from '../nutrition/recipe-filters';
import { mealTitle } from './meal-type';

/** One of the client's own past meals, as the phone keeps it for search and "log again". */
export type HistoryMeal = {
  id: string;
  eatenOn: IsoDate;
  eatenAt: string;
  /** When it was logged (meals.created_at; the phone's time while it waits to be sent); missing on an older copy = read as eatenAt. */
  loggedAt?: string;
  /** meals.meal_type as saved; missing = read from the time. */
  mealType?: string | null;
  name: string | null;
  macros: MealMacros;
  hasPhoto: boolean;
  coachMealId: string | null;
  /** The photo's thumbnail in the meal-photos bucket (left out by copies saved before it was kept). */
  thumbPath?: string | null;
  /** Nothing in it (shared isEmptyMeal); missing when read without its foods or on an older copy = not known to be empty. */
  empty?: boolean;
  /** Label numbers: typed on Type calories, or the ones every food of the meal knows; missing without any. */
  label?: LabelFields;
};

export type CoachMealPhoto = { path: string; thumbPath: string; width: number; height: number };

/** A live meal the coach shares with every client. */
export type CoachMeal = {
  id: string;
  name: string;
  macros: MealMacros;
  ingredients: string;
  howTo: string;
  photo: CoachMealPhoto | null;
  updatedAt: string;
};

/** Something the client can pick to fill a meal: a kind of own meal, or a coach meal. */
export type MealSearchItem = {
  key: string;
  source: 'own' | 'coach';
  name: string;
  macros: MealMacros;
  coachMealId: string | null;
  /** Times logged in the window (own meals; for a coach meal, the client's meals logged from it). */
  count: number;
  /** True when the meal has no name of its own: `name` is only the title shown ("Lunch"), never to be saved as a name. */
  unnamed?: boolean;
  lastEatenAt: string | null;
  lastEatenOn: IsoDate | null;
  /** Own meals: when one of this kind was last logged (not eaten): what a removed row comes back by. */
  lastLoggedAt?: string | null;
  /** Own meals: the id of the latest meal of this kind (its foods are listed by it). */
  lastMealId?: string | null;
  /** Own meals: the type the latest meal of this kind was saved with (meals.meal_type); missing = read from the time. */
  lastMealType?: string | null;
  /**
   * A thumbnail to show beside it: the newest photo of this kind of own meal (meal-photos bucket), or the coach
   * meal's photo (coach-meal-photos bucket, as `source` says). Null without one.
   */
  thumbPath?: string | null;
  /** Own meals: the label numbers typed with the latest meal of this kind, so logging it again keeps them. */
  label?: LabelFields;
};

const WINDOW_LOG_AGAIN = 28;
const WINDOW_SEARCH = 90;
const COLLATOR = new Intl.Collator('en', { sensitivity: 'base' });
const byName = (a: string, b: string) => COLLATOR.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);

/** Meals of one "kind": same normalised name and the same four numbers. */
function kindKey(name: string, m: MealMacros): string {
  return `${normalizeSearchText(name)}|${MACRO_KEYS.map((k) => m[k] ?? '').join('|')}`;
}

/** Meals with at least one macro within `days` days (today included), grouped by kind. */
function ownGroups(history: readonly HistoryMeal[], today: IsoDate, days: number, withUnnamed = true): MealSearchItem[] {
  const from = addDays(today, -(days - 1));
  const groups = new Map<string, MealSearchItem & { thumbAt: string | null }>();
  for (const m of history) {
    // An unnamed (Manual) meal is listed under its type ("Lunch"), as the Food log shows it, so it can be logged again.
    if (!withUnnamed && !m.name?.trim()) continue;
    const name = mealTitle({ name: m.name, eatenAt: m.eatenAt, mealType: m.mealType ?? null });
    if (!hasAnyMacro(m.macros) || m.eatenOn < from) continue;
    const key = kindKey(name, m.macros);
    const g = groups.get(key);
    if (!g) {
      groups.set(key, {
        key: `own:${key}`,
        source: 'own',
        name,
        unnamed: !m.name?.trim(),
        macros: m.macros,
        coachMealId: m.coachMealId,
        count: 1,
        lastEatenAt: m.eatenAt,
        lastEatenOn: m.eatenOn,
        lastLoggedAt: m.loggedAt ?? m.eatenAt,
        lastMealId: m.id,
        lastMealType: m.mealType ?? null,
        ...(m.label ? { label: m.label } : {}),
        thumbPath: m.thumbPath ?? null,
        thumbAt: m.thumbPath ? m.eatenAt : null,
      });
      continue;
    }
    g.count += 1;
    g.lastLoggedAt = laterOf(g.lastLoggedAt, m.loggedAt ?? m.eatenAt);
    if (m.thumbPath && (g.thumbAt === null || Date.parse(m.eatenAt) > Date.parse(g.thumbAt))) {
      g.thumbPath = m.thumbPath;
      g.thumbAt = m.eatenAt;
    }
    if (g.lastEatenAt === null || Date.parse(m.eatenAt) > Date.parse(g.lastEatenAt)) {
      g.name = name;
      g.unnamed = !m.name?.trim();
      g.coachMealId = m.coachMealId;
      g.lastEatenAt = m.eatenAt;
      g.lastEatenOn = m.eatenOn;
      g.lastMealId = m.id;
      g.lastMealType = m.mealType ?? null;
      if (m.label) g.label = m.label;
      else delete g.label;
    }
  }
  return [...groups.values()].map((g): MealSearchItem => {
    const item: MealSearchItem & { thumbAt?: string | null } = { ...g };
    delete item.thumbAt;
    return item;
  });
}

const recency = (a: MealSearchItem) => (a.lastEatenAt === null ? -Infinity : Date.parse(a.lastEatenAt));
/** Most logged, then most recent, then own before coach, then A to Z. */
function compareItems(a: MealSearchItem, b: MealSearchItem): number {
  return (
    b.count - a.count ||
    recency(b) - recency(a) ||
    (a.source === b.source ? 0 : a.source === 'own' ? -1 : 1) ||
    byName(a.name, b.name)
  );
}

/** "Log again in one tap": the client's most logged kinds of meal in the last 28 days (default up to 3). */
export function frequentMeals(
  history: readonly HistoryMeal[],
  today: IsoDate,
  opts: { days?: number; limit?: number } = {},
): MealSearchItem[] {
  return ownGroups(history, today, opts.days ?? WINDOW_LOG_AGAIN, false)
    .sort(compareItems)
    .slice(0, opts.limit ?? 3);
}

/**
 * Everything Log a meal can search: own kinds of meal from the last 90 days, plus the coach's meals. Own meals
 * logged from a listed coach meal fold into it (their count and recency boost it) instead of showing twice.
 */
export function mealSearchItems(history: readonly HistoryMeal[], coach: readonly CoachMeal[], today: IsoDate): MealSearchItem[] {
  const coachItems = new Map<string, MealSearchItem>(
    coach.map((c) => [
      c.id,
      {
        key: `coach:${c.id}`,
        source: 'coach',
        name: c.name,
        macros: c.macros,
        coachMealId: c.id,
        count: 0,
        lastEatenAt: null,
        lastEatenOn: null,
        thumbPath: c.photo?.thumbPath ?? null,
      },
    ]),
  );
  const own: MealSearchItem[] = [];
  for (const g of ownGroups(history, today, WINDOW_SEARCH)) {
    const c = g.coachMealId === null ? undefined : coachItems.get(g.coachMealId);
    if (!c) {
      own.push(g);
      continue;
    }
    c.count += g.count;
    if (g.lastEatenAt !== null && (c.lastEatenAt === null || Date.parse(g.lastEatenAt) > Date.parse(c.lastEatenAt))) {
      c.lastEatenAt = g.lastEatenAt;
      c.lastEatenOn = g.lastEatenOn;
    }
  }
  return [...own, ...coachItems.values()];
}

/**
 * Add a meal's "Recent & frequent" list before anything is typed: everything mealSearchItems gives, most logged
 * first, then most recent, then the coach's meals A to Z (default up to 8).
 */
export function recentAndFrequentMeals(
  history: readonly HistoryMeal[],
  coach: readonly CoachMeal[],
  today: IsoDate,
  limit = 8,
): MealSearchItem[] {
  return mostLoggedFirst(mealSearchItems(history, coach, today)).slice(0, limit);
}

/** The order of that list, uncut. */
export const mostLoggedFirst = (items: readonly MealSearchItem[]): MealSearchItem[] => [...items].sort(compareItems);

/** Log a meal's results: nothing until something is typed, best match tier first, then compareItems. */
export function searchMeals<T extends MealSearchItem>(items: readonly T[], query: string, limit = 8): T[] {
  const index = buildSmartIndex(items, (i) => ({ name: i.name }));
  return smartMatch(index, query)
    .sort((a, b) => a.tier - b.tier || compareItems(a.item, b.item))
    .slice(0, limit)
    .map((h) => h.item);
}

/** The grey line under a result: "610 kcal · 48 P · 62 C · 14 F · logged 6 times" / "· last Thu" / "· recipe". */
export function mealSearchMeta(item: MealSearchItem, today: IsoDate): string {
  const macros = compactMacroLine(item.macros);
  let tail: string;
  if (item.source === 'coach') tail = 'recipe';
  else if (item.count >= 2) tail = `logged ${item.count} times`;
  else if (item.lastEatenOn === null) tail = '';
  else {
    const back = diffDays(item.lastEatenOn, today);
    const label = shortDayLabel(item.lastEatenOn, today);
    tail = back <= 0 ? 'today' : back === 1 ? 'yesterday' : back < 7 ? `last ${label.slice(0, 3)}` : label;
  }
  return [macros, tail].filter(Boolean).join(' · ');
}

export type CoachMealChip = 'highProtein' | 'under500' | 'lowCarb';
export const COACH_MEAL_CHIPS: readonly { id: CoachMealChip; label: string }[] = [
  { id: 'highProtein', label: 'High protein' },
  { id: 'under500', label: 'Under 500 kcal' },
  { id: 'lowCarb', label: 'Low carb' },
];

const CHIP_TEST: Record<CoachMealChip, (m: MealMacros) => boolean> = {
  highProtein: NUMBER_PICK_TESTS.high_protein,
  under500: NUMBER_PICK_TESTS.under_500,
  lowCarb: NUMBER_PICK_TESTS.low_carb,
};

/** Meals from <coach>: the chips (all must match) and the search; A to Z with no search, by match tier with one. */
export function filterCoachMeals(meals: readonly CoachMeal[], query: string, chips: ReadonlySet<CoachMealChip>): CoachMeal[] {
  const passing = meals.filter((m) => [...chips].every((c) => CHIP_TEST[c](m.macros)));
  if (normalizeSearchText(query) === '') return [...passing].sort((a, b) => byName(a.name, b.name));
  return smartMatch(buildSmartIndex(passing, (m) => ({ name: m.name })), query)
    .sort((a, b) => a.tier - b.tier || byName(a.item.name, b.item.name))
    .map((h) => h.item);
}
