// N4 meal plan builder (coach web): pure helpers for the week grid. The server recomputes every number from the saved
// food, recipe or coach meal; the numbers kept here are only what the grid shows while building.
// Wording rules: no fasting, skipping or "cheat"; a day with nothing planned is a "Free day".
import {
  parseDecimal,
  MEAL_PLAN_LIMITS,
  addDays,
  countedItems,
  fitCheck,
  fitChip,
  groupNumber,
  sumMacros,
  type FitChip,
  type IsoDate,
  type MealPlanSlot,
  type PlanItem,
  type PlanMacros,
} from '@caltracker/shared';

export type BuilderKind = 'food' | 'recipe' | 'coach_meal' | 'quick' | 'pick';
export type BuilderItem = {
  /** Made in the browser, or the saved item's id. */
  key: string;
  week: number;
  day: number;
  slot: MealPlanSlot;
  position: number;
  /** Items of one meal sharing a non-null group are "or" choices (at most 3). */
  altGroup: number | null;
  kind: BuilderKind;
  /** food_version_id, recipe_version_id or coach_meal_id; null for a quick line or a recipe-book pick. */
  refId: string | null;
  servingLabel: string | null;
  quantity: number | null;
  name: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
};
export type NewItem = Omit<BuilderItem, 'key' | 'week' | 'day' | 'slot' | 'position' | 'altGroup'>;
export type Cell = { week: number; day: number; slot: MealPlanSlot };

const L = MEAL_PLAN_LIMITS;
const MAX_PER_MEAL = L.maxPosition + 1;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
/** A typed number ("12,5" and "12.5" are 12.5, "1,200" is 1200); empty or unreadable text is 0 (the callers' own checks then stop it). */
export const numOr0 = (s: string): number => {
  const n = parseDecimal(s);
  return n === null || Number.isNaN(n) ? 0 : n;
};

export const dayName = (day: number): string => DAYS[day - 1] ?? '';

const same = (a: Cell, b: Cell) => a.week === b.week && a.day === b.day && a.slot === b.slot;
const inCell = (i: BuilderItem, c: Cell) => same(i, c);
const byPlace = (a: BuilderItem, b: BuilderItem) => a.week - b.week || a.day - b.day || a.position - b.position;

export const newQuickItem = {
  quick: (name: string, m: PlanMacros): NewItem => ({ kind: 'quick', refId: null, servingLabel: null, quantity: null, name: name.trim(), ...m }),
  pick: (name: string, m: PlanMacros): NewItem => ({ kind: 'pick', refId: null, servingLabel: null, quantity: null, name: name.trim() || 'Pick from recipe book', ...m }),
};

export function cellItems(items: readonly BuilderItem[], cell: Cell): BuilderItem[] {
  return items.filter((i) => inCell(i, cell)).sort((a, b) => a.position - b.position);
}

/** A meal's items as rows: a plain item is one row with one option; "or" choices share a row. */
export function cellGroups(items: readonly BuilderItem[]): { group: number | null; options: BuilderItem[] }[] {
  const out: { group: number | null; options: BuilderItem[] }[] = [];
  for (const i of [...items].sort((a, b) => a.position - b.position)) {
    const hit = i.altGroup !== null ? out.find((g) => g.group === i.altGroup) : undefined;
    if (hit) hit.options.push(i);
    else out.push({ group: i.altGroup, options: [i] });
  }
  return out;
}

/** Adds an item to a meal (or as another choice next to `choiceWith`). A refusal comes back as `problem`, items unchanged. */
export function addToCell(
  items: readonly BuilderItem[],
  cell: Cell,
  item: NewItem,
  opts: { choiceWith?: string; makeKey?: () => string } = {},
): { items: BuilderItem[]; problem: string | null } {
  const keep = [...items];
  const here = cellItems(items, cell);
  if (here.length >= MAX_PER_MEAL) return { items: keep, problem: `A meal has at most ${MAX_PER_MEAL} items.` };
  if (items.filter((i) => i.week === cell.week && i.day === cell.day).length >= L.maxItemsPerDay) return { items: keep, problem: `A day has at most ${L.maxItemsPerDay} items.` };
  if (items.length >= L.maxItemsPerVersion) return { items: keep, problem: `A plan has at most ${L.maxItemsPerVersion} items.` };
  let altGroup: number | null = null;
  let next = [...items];
  if (opts.choiceWith) {
    const target = here.find((i) => i.key === opts.choiceWith);
    if (!target) return { items: keep, problem: 'That item is not in this meal.' };
    if (target.altGroup !== null) altGroup = target.altGroup;
    else {
      const used = new Set(here.map((i) => i.altGroup));
      altGroup = Array.from({ length: 10 }, (_, n) => n).find((n) => !used.has(n)) ?? null;
      if (altGroup === null) return { items: keep, problem: 'This meal has too many choices.' };
      next = next.map((i) => (i.key === target.key ? { ...i, altGroup } : i));
    }
    if (here.filter((i) => i.altGroup === altGroup || i.key === target.key).length >= L.maxChoices) return { items: keep, problem: `Offer up to ${L.maxChoices} choices in one meal.` };
  }
  const position = here.length === 0 ? 0 : Math.max(...here.map((i) => i.position)) + 1;
  const key = opts.makeKey ? opts.makeKey() : crypto.randomUUID();
  next.push({ ...item, key, ...cell, position, altGroup });
  return { items: next.sort(byPlace), problem: null };
}

type Added = { items: BuilderItem[]; keys: string[]; problem: string | null };

/** One add to several days of the tapped day's week. All days or none: the first day that refuses is named. */
export function addToDays(
  items: readonly BuilderItem[],
  cell: Cell,
  item: NewItem,
  days: readonly number[],
  opts: { asChoice?: boolean; makeKey?: () => string } = {},
): Added {
  const makeKey = opts.makeKey ?? (() => crypto.randomUUID());
  let next = [...items];
  const keys: string[] = [];
  for (const day of [...days].sort((a, b) => a - b)) {
    const target = { ...cell, day };
    const first = opts.asChoice ? cellItems(next, target)[0] : undefined;
    const key = makeKey();
    const out = addToCell(next, target, item, { makeKey: () => key, ...(first ? { choiceWith: first.key } : {}) });
    if (out.problem) return { items: [...items], keys: [], problem: days.length > 1 ? `${dayName(day)}: ${out.problem}` : out.problem };
    next = out.items;
    keys.push(key);
  }
  return { items: next, keys, problem: null };
}

/** "Copy to N days": the whole meal, choices kept, next to whatever each day already has. All days or none. */
export function copyMealToDays(items: readonly BuilderItem[], from: Cell, days: readonly number[], makeKey: () => string = () => crypto.randomUUID()): Added {
  const source = cellItems(items, from);
  let next = [...items];
  const keys: string[] = [];
  for (const day of [...days].sort((a, b) => a - b)) {
    if (day === from.day) continue;
    const groups = new Map<number, string>();
    for (const i of source) {
      const { altGroup, kind, refId, servingLabel, quantity, name, kcal, protein, carbs, fat } = i;
      const item: NewItem = { kind, refId, servingLabel, quantity, name, kcal, protein, carbs, fat };
      const mate = altGroup === null ? undefined : groups.get(altGroup);
      const key = makeKey();
      const out = addToCell(next, { ...from, day }, item, { makeKey: () => key, ...(mate ? { choiceWith: mate } : {}) });
      if (out.problem) return { items: [...items], keys: [], problem: `${dayName(day)}: ${out.problem}` };
      if (altGroup !== null && !mate) groups.set(altGroup, key);
      next = out.items;
      keys.push(key);
    }
  }
  return { items: next, keys, problem: null };
}

/** "Mon to Fri", "Mon, Wed", "every day": the days named in the message after an add. */
export function daysText(days: readonly number[]): string {
  const d = [...days].sort((a, b) => a - b);
  if (d.length === 7) return 'every day';
  if (d.length >= 3 && d[d.length - 1]! - d[0]! === d.length - 1) return `${dayName(d[0]!)} to ${dayName(d[d.length - 1]!)}`;
  return d.map(dayName).join(', ');
}

/** Removes an item; a choice left with one option becomes a plain item. */
export function removeItem(items: readonly BuilderItem[], key: string): BuilderItem[] {
  const gone = items.find((i) => i.key === key);
  const rest = items.filter((i) => i.key !== key);
  if (!gone || gone.altGroup === null) return rest;
  const mates = rest.filter((i) => inCell(i, gone) && i.altGroup === gone.altGroup);
  return mates.length === 1 ? rest.map((i) => (i.key === mates[0]!.key ? { ...i, altGroup: null } : i)) : rest;
}

/** Replaces one item with another in the same place (the inline swap on a cell). */
export function swapItem(items: readonly BuilderItem[], key: string, replacement: NewItem): BuilderItem[] {
  return items.map((i) => (i.key === key ? { ...replacement, key: i.key, week: i.week, day: i.day, slot: i.slot, position: i.position, altGroup: i.altGroup } : i));
}

/**
 * The swap pop-over's quick picks (mockup 3): up to `max` other meals the plan already uses for the same slot, each with
 * its calorie difference from the item being swapped. Recipe-book slots are not offered (they are budgets, not meals).
 */
export function swapSuggestions(items: readonly BuilderItem[], key: string, max = 3): { item: NewItem; delta: number }[] {
  const current = items.find((i) => i.key === key);
  if (!current) return [];
  const id = (i: BuilderItem) => [i.kind, i.refId, i.servingLabel, i.quantity, i.name, i.kcal].join('|');
  const seen = new Set([id(current)]);
  const out: { item: NewItem; delta: number }[] = [];
  for (const i of items.filter((x) => x.slot === current.slot && x.kind !== 'pick').sort(byPlace)) {
    if (seen.has(id(i))) continue;
    seen.add(id(i));
    const { kind, refId, servingLabel, quantity, name, kcal, protein, carbs, fat } = i;
    out.push({ item: { kind, refId, servingLabel, quantity, name, kcal, protein, carbs, fat }, delta: Math.round(kcal - current.kcal) });
    if (out.length === max) break;
  }
  return out;
}

function copyCells(items: readonly BuilderItem[], from: Pick<Cell, 'week' | 'day'>, to: Pick<Cell, 'week' | 'day'>, makeKey: () => string): BuilderItem[] {
  const copies = items.filter((i) => i.week === from.week && i.day === from.day).map((i) => ({ ...i, key: makeKey(), week: to.week, day: to.day }));
  return [...items.filter((i) => !(i.week === to.week && i.day === to.day)), ...copies].sort(byPlace);
}

/** Copy day: replaces everything on the target day with the source day's meals (choices kept). */
export function copyDay(items: readonly BuilderItem[], from: Pick<Cell, 'week' | 'day'>, to: Pick<Cell, 'week' | 'day'>, makeKey: () => string = () => crypto.randomUUID()): BuilderItem[] {
  if (from.week === to.week && from.day === to.day) return [...items];
  return copyCells(items, from, to, makeKey);
}

/** Copy week: replaces every day of the target week. */
export function copyWeek(items: readonly BuilderItem[], fromWeek: number, toWeek: number, makeKey: () => string = () => crypto.randomUUID()): BuilderItem[] {
  if (fromWeek === toWeek) return [...items];
  let out = items.filter((i) => i.week !== toWeek);
  for (const i of items.filter((x) => x.week === fromWeek)) out = [...out, { ...i, key: makeKey(), week: toWeek }];
  return out.sort(byPlace);
}

/** A client pick has no numbers of its own (30 Dec 2026): a budget on an older plan counts for nothing either. */
const numbered = (items: readonly BuilderItem[]) => items.filter((i) => i.kind !== 'pick');

/** The day's planned numbers (first option of each choice counts); null = a free day. */
export function dayTotals(items: readonly BuilderItem[], week: number, day: number): PlanMacros | null {
  const here = items.filter((i) => i.week === week && i.day === day);
  if (here.length === 0) return null;
  const slots = new Set(here.map((i) => i.slot));
  return sumMacros([...slots].flatMap((s) => countedItems(toPlanItems(numbered(here.filter((i) => i.slot === s))))));
}

/** One meal's counted total (the first option of a choice counts, as in the day total); null when the meal is empty. */
export function cellTotals(items: readonly BuilderItem[], cell: Cell): PlanMacros | null {
  const here = numbered(cellItems(items, cell));
  return here.length === 0 ? null : sumMacros(countedItems(toPlanItems(here)));
}

/** The chip under a day total: tick, arrow with percent, or dash. No words (labels are for screen readers and hover). */
export function dayChip(plannedKcal: number | null, targetKcal: number | null): FitChip {
  return fitChip(fitCheck(plannedKcal, targetKcal));
}

export function toPlanItems(items: readonly BuilderItem[]): PlanItem[] {
  return items.map((i) => ({ id: i.key, week: i.week, day: i.day, slot: i.slot, position: i.position, name: i.name, altGroup: i.altGroup, kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat }));
}

export type PlanRow = {
  id: string;
  week: number;
  day: number;
  slot: string;
  position: number;
  alt_group: number | null;
  kind: string;
  food_version_id: string | null;
  recipe_version_id: string | null;
  coach_meal_id: string | null;
  serving_label: string | null;
  quantity: number | string | null;
  name: string;
  kcal: number | string;
  protein_g: number | string;
  carbs_g: number | string;
  fat_g: number | string;
};

export function itemsFromRows(rows: readonly PlanRow[]): BuilderItem[] {
  return rows
    .map((r) => ({
      key: r.id,
      week: r.week,
      day: r.day,
      slot: r.slot as MealPlanSlot,
      position: r.position,
      altGroup: r.alt_group,
      kind: r.kind as BuilderKind,
      refId: r.food_version_id ?? r.recipe_version_id ?? r.coach_meal_id,
      servingLabel: r.serving_label,
      quantity: r.quantity === null ? null : Number(r.quantity),
      name: r.name,
      kcal: Number(r.kcal),
      protein: Number(r.protein_g),
      carbs: Number(r.carbs_g),
      fat: Number(r.fat_g),
    }))
    .sort(byPlace);
}

/** `dayTargets`: absent = the server keeps what was saved; `{}` = no day targets; otherwise the coach's inputs (see meal-plan-week.ts). */
export type PlanForm = { id: string | null; name: string; note: string; cycleWeeks: number; dayTargets?: Record<string, unknown> };

/** One item as the definer functions take it (no week or day): refs only for food, recipe and coach meal items. */
export function toItemPayload(i: NewItem, position: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const base = { kind: i.kind, position, alt_group: null, ...extra };
  switch (i.kind) {
    case 'food':
      return { ...base, food_version_id: i.refId, serving_label: i.servingLabel, quantity: i.quantity };
    case 'recipe':
      return { ...base, recipe_version_id: i.refId, serving_label: i.servingLabel, quantity: i.quantity };
    case 'coach_meal':
      return { ...base, coach_meal_id: i.refId };
    default:
      return { ...base, name: i.name, kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat };
  }
}

/** The `p_plan` for `save_meal_plan`. Food, recipe and coach meal items send only a reference (the server reads the numbers). */
export function toSavePlan(workspaceId: string, form: PlanForm, items: readonly BuilderItem[]): Record<string, unknown> {
  const out: Record<string, unknown>[] = items
    .filter((i) => i.week <= form.cycleWeeks)
    .map((i) => {
      const base = { kind: i.kind, week: i.week, day: i.day, slot: i.slot, position: i.position, alt_group: i.altGroup };
      switch (i.kind) {
        case 'food':
          return { ...base, food_version_id: i.refId, serving_label: i.servingLabel, quantity: i.quantity };
        case 'recipe':
          return { ...base, recipe_version_id: i.refId, serving_label: i.servingLabel, quantity: i.quantity };
        case 'coach_meal':
          return { ...base, coach_meal_id: i.refId };
        default:
          return { ...base, name: i.name, kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat };
      }
    });
  return { workspace_id: workspaceId, ...(form.id ? { id: form.id } : {}), name: form.name.trim(), note: form.note.trim(), cycle_weeks: form.cycleWeeks, items: out, ...(form.dayTargets !== undefined ? { day_targets: form.dayTargets } : {}) };
}

// ---- assign dialog -------------------------------------------------------------------------------------------------

export type DayTotalsMap = Record<string, { kcal: number }>;
export type AssignSummary = { state: 'fits' | 'check' | 'below' | 'none'; lines: string[] };

const label = (key: string, multiWeek: boolean) => {
  const [w, d] = key.split('-').map(Number) as [number, number];
  return multiWeek ? `Week ${w} ${dayName(d)}` : dayName(d);
};

/** How a plan fits one client: below their minimum or more than 10% off their day target only warns ("You can still assign."). */
export function assignSummary(totals: DayTotalsMap, target: { calories: number | null; minCalories: number | null } | null, firstName: string): AssignSummary {
  const keys = Object.keys(totals).sort();
  const multi = keys.some((k) => !k.startsWith('1-'));
  const who = firstName.trim() || 'the client';
  if (!target || (target.calories === null && target.minCalories === null)) return { state: 'none', lines: ['No calorie target to compare with yet.'] };
  const min = target.minCalories;
  const below = min === null ? [] : keys.filter((k) => totals[k]!.kcal < min);
  if (below.length > 0 && min !== null) {
    const first = below[0]!;
    const lowest = below.reduce((a, b) => (totals[b]!.kcal < totals[a]!.kcal ? b : a));
    return {
      state: 'below',
      lines: [
        below.length === 1
          ? `${label(first, multi)} is ${groupNumber(totals[first]!.kcal)} kcal, under their minimum of ${groupNumber(min)}. You can still assign.`
          : `${below.length} days are under their minimum of ${groupNumber(min)} kcal (lowest: ${label(lowest, multi)}, ${groupNumber(totals[lowest]!.kcal)}). You can still assign.`,
      ],
    };
  }
  const off = target.calories === null ? [] : keys.flatMap((k) => { const f = fitCheck(totals[k]!.kcal, target.calories); return f.kind === 'under' || f.kind === 'over' ? [{ k, f }] : []; });
  if (off.length > 0 && target.calories !== null) {
    const worst = off.reduce((a, b) => (b.f.pct > a.f.pct ? b : a));
    const word = worst.f.kind === 'under' ? 'under' : 'over';
    const extra = off.length > 1 ? ` ${off.length - 1} more ${off.length === 2 ? 'day is' : 'days are'} off too.` : '';
    return { state: 'check', lines: [`${label(worst.k, multi)} is ${worst.f.pct}% ${word} ${who}’s ${groupNumber(target.calories)} kcal target. You can still assign.${extra}`] };
  }
  return { state: 'fits', lines: [`All ${keys.length} planned days are within 10% of ${who}’s day target.`] };
}

/** The last planned day when a plan ends now: yesterday, but never before the day the plan started or after its end. */
export function endPlanLastDay(startsOn: IsoDate, endsOn: IsoDate, today: IsoDate): IsoDate {
  const yesterday = addDays(today, -1);
  const last = yesterday < endsOn ? yesterday : endsOn;
  return last < addDays(startsOn, -1) ? addDays(startsOn, -1) : last;
}
