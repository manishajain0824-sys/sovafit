// The serving box a "+" opens on Add food (MJ, 24 Dec): a meal at ½, 1, 2 or any number of servings. What the box shows is
// worked out from the same amounts it adds. Unit tested in serving-sheet.test.ts.
import { AMOUNT_MAX, amountText, contentsLine, gramsPerServingOf, hiddenKey, itemTooLarge, laterOf, mealSignature, parseAmount, parseFoodAmount, parseNutrient, recentDayLabel, scaleLabel, scaleLoggedItem, scaleMacros, servingCount, stepAmount, type HistoryMeal, type IsoDate, type LabelFields, type LoggedItem, type MealMacros, type MealSearchItem, type ServingCount } from '@caltracker/shared';
import { copyItem } from './food-logic';
import { mealSlot } from './log-meal-logic';
import type { PickedMeal } from './logged-meal-pick';
import type { QuickItem } from './quick-add';
import type { RecipeItem } from './recipes-logic';

export type MealBox = {
  /** The row's key: the "Added" tick and the add's own keys belong to it. */
  key: string;
  /** The past meal it comes from: the same meal in another list is the same source. */
  source: string;
  title: string;
  /** "Lunch · Yesterday" */
  sub: string;
  /** In meal order; empty for a meal whose calories were typed. */
  items: LoggedItem[];
  /** Set when "Choose foods one by one" can open. */
  card: PickedMeal | null;
  /** A recipe (Assigned): logged as servings of this version. It has no foods and no meal of its own. */
  recipe?: { versionId: string; kcal: number };
  /** The logged or assigned meal, logged again by its numbers when it has no foods, or when there is no signal. */
  meal: MealSearchItem | null;
  /** What the add and its tick are kept under: every size the row holds, `key` first (the row takes another key when a new size is logged). */
  keys: readonly string[];
  /** How many servings the meal is as it was last logged (the box's foods and numbers are for that many). */
} & ServingCount;

/** What a merged row says about its size and the other rows in it. */
export type RowSize = ServingCount & { keys?: readonly string[] };
const ONE: RowSize = { servings: 1 };

export const pastMealKeys = (m: { mealId: string; mealIds?: readonly string[] }): string[] => (m.mealIds ?? [m.mealId]).map((id) => `meal:${id}`);
export const loggedMealKeys = (keys: readonly string[]): string[] => keys.map((k) => `logged:${k}`);

/** How many times the last log `servings` is. The number the box opens with is that log as it was, also when it is rounded. */
const timesLast = (box: MealBox, servings: number): number => (servings === box.servings ? 1 : servings / (box.exact ?? box.servings));

export const SERVING_CHIPS = [
  { text: '0.5', label: '½' },
  { text: '1', label: '1' },
  { text: '2', label: '2' },
] as const;
const tooManyServings = (text: string) => (parseNutrient(text) ?? 0) > AMOUNT_MAX;

/** One tap on − or +: the shared half step (stepAmount), never above what the box takes. */
export function stepServings(text: string, direction: 1 | -1): string {
  const from = tooManyServings(text) ? AMOUNT_MAX : (parseAmount(text) ?? 0);
  return amountText(stepAmount(from, direction));
}

/** "½ serving", "1 serving", "1.5 servings" */
export const servingsText = (n: number): string => `${n === 0.5 ? '½' : amountText(n)} serving${n <= 1 ? '' : 's'}`;

export const addButtonTitle = (foods: number, meal: string): string => (foods === 0 ? `Add to ${meal}` : `Add ${foods} food${foods === 1 ? '' : 's'} to ${meal}`);

const dayWord = (day: IsoDate, today: IsoDate) => recentDayLabel(day, today).replace(/^./, (c) => c.toUpperCase());

/**
 * True when the foods read for a meal are all of it. The list leaves out recipes, deleted foods and all but the newest 400
 * items, so foods that do not add up to the meal's own calories are only a part, and are never added in its place.
 */
export const isWholeMeal = (foods: readonly LoggedItem[], calories: number | null): boolean =>
  foods.length > 0 && calories !== null && Math.abs(foods.reduce((s, i) => s + i.kcal, 0) - calories) <= 1;

/**
 * "Add all N". `saved` is that meal in the client's history. Null when it is not there: whether the foods are the whole meal
 * is then unknown and so are its numbers, so the caller opens the list of foods instead, where each one is seen and ticked.
 */
export function pastMealBox(card: PickedMeal & { mealIds?: readonly string[] }, today: IsoDate, saved: HistoryMeal | undefined, size: RowSize = ONE): MealBox | null {
  if (!saved) return null;
  const whole = isWholeMeal(card.items, saved.macros.calories);
  return {
    key: `meal:${card.mealId}`,
    keys: pastMealKeys(card),
    source: card.mealId,
    title: card.contents,
    sub: `${card.slot} · ${dayWord(card.eatenOn, today)}`,
    items: whole ? card.items : [],
    card: whole ? card : null,
    // Its own name, or the foods as its title only (never saved as a name). Not a "copy:" key: those are logged once a day.
    meal: whole ? null : { ...copyItem(saved), key: `again:${saved.id}`, name: saved.name?.trim() || card.contents, unnamed: !saved.name?.trim() },
    ...servingCount(size),
  };
}

/** A row of Logged meals, Assigned or the meal search. `foods` are the foods read for it (none when only numbers were typed). */
export function loggedMealBox(meal: MealSearchItem, title: string, foods: readonly LoggedItem[], today: IsoDate, size: RowSize = ONE): MealBox {
  const items = (isWholeMeal(foods, meal.macros.calories) ? [...foods] : []).sort((a, b) => a.position - b.position);
  const slot = mealSlot(meal);
  const first = items[0];
  const card: PickedMeal | null =
    first && slot
      ? { hideKey: hiddenKey(mealSignature(items)), lastLoggedAt: items.reduce<string | null>((at, i) => laterOf(at, i.loggedAt ?? i.eatenAt), null) ?? first.eatenAt, mealId: first.mealId, slot, eatenOn: first.eatenOn, eatenAt: first.eatenAt, items, contents: contentsLine(items.map((i) => i.name.trim())), kcal: Math.round(items.reduce((s, i) => s + i.kcal, 0)) }
      : null;
  return { key: `logged:${meal.key}`, keys: loggedMealKeys(size.keys ?? [meal.key]), source: meal.lastMealId ?? meal.key, title, sub: [slot, meal.lastEatenOn ? dayWord(meal.lastEatenOn, today) : null].filter(Boolean).join(' · '), items, card, meal, ...servingCount(size) };
}

/** + on a recipe in Assigned: the same box, in servings of the recipe. It needs signal, as on the recipe page. */
export function recipeBox(r: Pick<RecipeItem, 'id' | 'name' | 'versionId' | 'perServing'>): MealBox {
  const key = `recipe:${r.id}`;
  return { key, keys: [key], source: key, title: r.name, sub: '', items: [], card: null, meal: null, recipe: { versionId: r.versionId, kcal: r.perServing.kcal }, servings: 1 };
}

export type MealNumbers = { macros: MealMacros; label?: LabelFields };
export type MealBoxAt = { servings: number | null; kcal: number | null; problem: string | null; foods: QuickItem[] } & Partial<MealNumbers>;

const TOO_MUCH = 'That is more than one food can hold. Try fewer servings.';

/** The meal's own numbers for `servings` of it (typed label numbers too); null when it has none or one meal can't hold them. */
export function mealNumbersAt(box: MealBox, servings: number): MealNumbers | null {
  if (!box.meal) return null;
  const times = timesLast(box, servings);
  const macros = scaleMacros(box.meal.macros, times);
  const label = box.meal.label ? scaleLabel(box.meal.label, times) : undefined;
  return macros === null || label === null ? null : { macros, ...(label ? { label } : {}) };
}

/** The box at the servings typed: its kcal, what would be added, and why it can't be when it can't. */
export function mealBoxAt(box: MealBox, text: string): MealBoxAt {
  const servings = parseAmount(text);
  if (servings === null) return { servings, kcal: null, problem: tooManyServings(text) ? 'Enter 10,000 servings or fewer.' : 'Enter servings above 0.', foods: [] };
  if (box.recipe) {
    const kcal = box.recipe.kcal * servings;
    if (itemTooLarge(kcal)) return { servings, kcal: null, problem: TOO_MUCH, foods: [] };
    return { servings, kcal: Math.round(kcal), problem: null, foods: [{ versionId: box.recipe.versionId, servingLabel: '1 serving', quantity: servings, recipe: true }] };
  }
  if (box.items.length === 0) {
    if (!box.meal) return { servings, kcal: null, problem: null, foods: [] };
    const numbers = mealNumbersAt(box, servings);
    if (!numbers) return { servings, kcal: null, problem: 'That is more than one meal can hold. Try fewer servings.', foods: [] };
    const { calories } = numbers.macros;
    return { servings, kcal: calories === null ? null : Math.round(calories), problem: null, foods: [], ...numbers };
  }
  const times = timesLast(box, servings);
  let kcal = 0;
  const foods: QuickItem[] = [];
  for (const i of box.items) {
    const quantity = parseFoodAmount(amountText(i.quantity * times), gramsPerServingOf(i.servingLabel));
    const k = quantity === null ? 0 : scaleLoggedItem(i, quantity).kcal;
    if (quantity === null || itemTooLarge(k)) return { servings, kcal: null, problem: TOO_MUCH, foods: [] };
    kcal += k;
    foods.push({ versionId: i.versionId, servingLabel: i.servingLabel, quantity });
  }
  return { servings, kcal: Math.round(kcal), problem: null, foods };
}
