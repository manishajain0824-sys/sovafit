// The same meal shown once (MJ, 24 Dec): the same foods in the same proportions are one row, whatever the size. One serving
// is the amount logged the FIRST time; any other size reads as that many servings. Pure functions: the first amounts come
// from the database (first_meal_amounts), because the phone reads only the client's newest foods.
import type { LoggedItem } from './recent-foods';

/** How much of one food a meal holds. `food` and `unit` say which; the same food twice in a meal is one entry. */
export type MealAmount = { food: string; unit: string; quantity: number };
/** One exact amount of a meal: the meals asked about that hold it, and when it was first logged. */
export type LoggedAmount = { mealIds: string[]; firstAt: string; items: MealAmount[] };
/** How many servings of the first log a meal is, to 2 decimals. `exact` is there when that is a rounded number: amounts are
 *  worked out with it, so 1 serving is the first log again (3 eggs, then 1: 0.33 is shown, a third is meant). */
export type ServingCount = { servings: number; exact?: number };
/** Which row a meal belongs to, and its size. */
export type MealSize = { row: string } & ServingCount;

/** The most meals first_meal_amounts answers for in one call. */
export const MEALS_ASKED_MAX = 200;
/** Amounts are stored with 2 decimals, so each can be this far from the true one. */
const HALF_STEP = 0.005;
const EPS = 1e-9;
/** The most servings the serving box takes. */
const MOST = 10_000;
const round2 = (x: number) => Math.round(x * 100) / 100;
const unitKey = (label: string) => label.trim().toLowerCase();
const amountId = (a: Pick<MealAmount, 'food' | 'unit'>) => `${a.food}|${a.unit}`;
const sorted = (items: readonly MealAmount[]): MealAmount[] => [...items].sort((a, b) => (amountId(a) < amountId(b) ? -1 : 1));

function summed(items: readonly MealAmount[]): MealAmount[] {
  const by = new Map<string, MealAmount>();
  for (const i of items) {
    const a = { food: i.food, unit: unitKey(i.unit), quantity: i.quantity };
    const g = by.get(amountId(a));
    if (g) g.quantity = round2(g.quantity + a.quantity);
    else by.set(amountId(a), a);
  }
  return sorted([...by.values()]);
}

/** What a logged meal holds, as the database counts it. */
export const mealAmounts = (items: readonly Pick<LoggedItem, 'foodId' | 'servingLabel' | 'quantity'>[]): MealAmount[] =>
  summed(items.map((i) => ({ food: i.foodId, unit: i.servingLabel, quantity: i.quantity })));

/**
 * How many servings of `first` these amounts are, or null when they are not the same foods, in the same units and
 * proportions. Every food must allow the same number once rounding to 2 decimals is taken into account (half of 0.25 is
 * stored as 0.13); a round half or quarter is preferred, else the most exact food decides.
 */
export const servingsOf = (first: readonly MealAmount[], amounts: readonly MealAmount[]): number | null => countOf(first, amounts)?.servings ?? null;

function countOf(first: readonly MealAmount[], amounts: readonly MealAmount[]): ServingCount | null {
  if (first.length === 0 || first.length !== amounts.length) return null;
  const [a, b] = [sorted(first), sorted(amounts)];
  let low = 0;
  let high = Infinity;
  let exact = { size: 0, servings: 0 };
  let same = true;
  for (let i = 0; i < a.length; i++) {
    const [f, q] = [a[i]!, b[i]!];
    if (amountId(f) !== amountId(q) || !(f.quantity > 0) || !(q.quantity > 0)) return null;
    if (f.quantity !== q.quantity) same = false;
    low = Math.max(low, (q.quantity - HALF_STEP) / (f.quantity + HALF_STEP));
    high = Math.min(high, f.quantity > HALF_STEP ? (q.quantity + HALF_STEP) / (f.quantity - HALF_STEP) : Infinity);
    const size = Math.min(f.quantity, q.quantity);
    if (size > exact.size) exact = { size, servings: q.quantity / f.quantity };
  }
  if (same) return { servings: 1 };
  if (low > high + EPS) return null;
  const quarter = Math.round(exact.servings * 4) / 4;
  const count = quarter > 0 && quarter >= low - EPS && quarter <= high + EPS ? quarter : exact.servings;
  const servings = round2(count);
  if (!(servings > 0 && servings <= MOST)) return null;
  return Math.abs(count - servings) > EPS ? { servings, exact: count } : { servings };
}

const byFirst = (a: LoggedAmount, b: LoggedAmount) => Date.parse(a.firstAt) - Date.parse(b.firstAt);
const idOf = (items: readonly MealAmount[]) => items.map((i) => `${amountId(i)}|${i.quantity}`).join('#');

/**
 * The row and size of each meal. `answer`: what the database said (or said last time); null when it never did. `local`:
 * meals whose foods the phone holds in full. A meal the answer does not hold (just logged, or no signal) is compared with
 * the first amounts it does hold; with none to compare with, the sizes still share a row but their number of servings is
 * unknown, so each reads as 1.
 */
export function mealSizes(answer: readonly LoggedAmount[] | null, local: readonly { mealId: string; loggedAt: string; items: readonly MealAmount[] }[]): Map<string, MealSize> {
  const out = new Map<string, MealSize>();
  const known = new Map(local.map((m) => [m.mealId, idOf(summed(m.items))]));
  const firsts: { row: string; items: MealAmount[]; counted: boolean }[] = [];
  const place = (items: MealAmount[], counted: boolean): MealSize => {
    for (const f of firsts) {
      const count = countOf(f.items, items);
      if (count) return { row: f.row, ...(f.counted ? count : { servings: 1 }) };
    }
    const row = `${firsts.length}:${idOf(items)}`;
    firsts.push({ row, items, counted });
    return { row, servings: 1 };
  };
  for (const a of [...(answer ?? [])].sort(byFirst)) {
    const items = summed(a.items);
    if (items.length === 0) continue;
    const size = place(items, true);
    // A meal edited since a kept answer goes by the foods it holds now.
    for (const id of a.mealIds) if (!known.has(id) || known.get(id) === idOf(items)) out.set(id, size);
  }
  const rest = local.filter((m) => !out.has(m.mealId) && m.items.length > 0).sort((a, b) => Date.parse(a.loggedAt) - Date.parse(b.loggedAt));
  for (const m of rest) out.set(m.mealId, place(summed(m.items), false));
  return out;
}

/** The database's answer (or the copy kept on the phone), with anything unreadable left out; null when it is not one. */
export function readLoggedAmounts(value: unknown): LoggedAmount[] | null {
  if (!Array.isArray(value)) return null;
  const out: LoggedAmount[] = [];
  for (const v of value as unknown[]) {
    const r = v as { meal_ids?: unknown; first_at?: unknown; items?: unknown } | null;
    if (!r || typeof r.first_at !== 'string' || Number.isNaN(Date.parse(r.first_at)) || !Array.isArray(r.meal_ids) || !Array.isArray(r.items)) continue;
    const items = (r.items as unknown[]).map((i) => i as { food?: unknown; unit?: unknown; quantity?: unknown } | null);
    if (items.length === 0 || !items.every((i) => i && typeof i.food === 'string' && typeof i.unit === 'string' && Number(i.quantity) > 0)) continue;
    out.push({
      mealIds: r.meal_ids.filter((x): x is string => typeof x === 'string'),
      firstAt: r.first_at,
      items: items.map((i) => ({ food: i!.food as string, unit: i!.unit as string, quantity: Number(i!.quantity) })),
    });
  }
  return out;
}
