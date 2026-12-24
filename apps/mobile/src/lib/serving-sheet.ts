// The serving box a "+" opens on Add food (MJ, 24 Dec): a meal at ½, 1, 2 or any number of servings. What the box shows is
// worked out from the same amounts it adds. Unit tested in serving-sheet.test.ts.
import { MACRO_KEYS, MACRO_LIMITS, amountText, contentsLine, gramsPerServingOf, itemTooLarge, parseAmount, parseFoodAmount, recentDayLabel, scaleLabel, scaleLoggedItem, type IsoDate, type LabelFields, type LoggedItem, type LoggedMealCard, type MealMacros, type MealSearchItem } from '@caltracker/shared';
import { mealSlot } from './log-meal-logic';
import type { QuickItem } from './quick-add';

export type MealBox = {
  /** The row's key: the "Added" tick and the add's own keys belong to it. */
  key: string;
  title: string;
  /** "Lunch · Yesterday" */
  sub: string;
  /** In meal order; empty for a meal whose calories were typed. */
  items: LoggedItem[];
  /** The meal's own numbers at 1 serving, used when it has no foods. */
  macros: MealMacros | null;
  /** Set when "Choose foods one by one" can open. */
  card: LoggedMealCard | null;
  /** The logged or assigned meal, logged again by its numbers when it has no foods. */
  meal: MealSearchItem | null;
};

export const SERVING_CHIPS = [
  { text: '0.5', label: '½' },
  { text: '1', label: '1' },
  { text: '2', label: '2' },
] as const;
const STEP = 0.5;

export function stepServings(text: string, direction: 1 | -1): string {
  return amountText(Math.max(STEP, (parseAmount(text) ?? 0) + direction * STEP));
}

/** "½ serving", "1 serving", "1.5 servings" */
export const servingsText = (n: number): string => `${n === 0.5 ? '½' : amountText(n)} serving${n <= 1 ? '' : 's'}`;

export const addButtonTitle = (foods: number, meal: string): string => (foods === 0 ? `Add to ${meal}` : `Add ${foods} food${foods === 1 ? '' : 's'} to ${meal}`);

const dayWord = (day: IsoDate, today: IsoDate) => recentDayLabel(day, today).replace(/^./, (c) => c.toUpperCase());

export function pastMealBox(card: LoggedMealCard, today: IsoDate): MealBox {
  return { key: `meal:${card.mealId}`, title: card.contents, sub: `${card.slot} · ${dayWord(card.eatenOn, today)}`, items: card.items, macros: null, card, meal: null };
}

/** A row of Logged meals, Assigned or the meal search. `foods` are the foods logged in it (none when only numbers were typed). */
export function loggedMealBox(meal: MealSearchItem, title: string, foods: readonly LoggedItem[], today: IsoDate): MealBox {
  const items = [...foods].sort((a, b) => a.position - b.position);
  const slot = mealSlot(meal);
  const first = items[0];
  const card: LoggedMealCard | null =
    first && slot
      ? { mealId: first.mealId, slot, eatenOn: first.eatenOn, eatenAt: first.eatenAt, items, contents: contentsLine(items.map((i) => i.name.trim())), kcal: Math.round(items.reduce((s, i) => s + i.kcal, 0)) }
      : null;
  return { key: `logged:${meal.key}`, title, sub: [slot, meal.lastEatenOn ? dayWord(meal.lastEatenOn, today) : null].filter(Boolean).join(' · '), items, macros: meal.macros, card, meal };
}

export type MealBoxAt = { servings: number | null; kcal: number | null; problem: string | null; foods: QuickItem[]; macros?: MealMacros; label?: LabelFields };

const TOO_MUCH = 'That is more than one food can hold. Try fewer servings.';
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The box at the servings typed: its kcal, what would be added, and why it can't be when it can't. */
export function mealBoxAt(box: MealBox, text: string): MealBoxAt {
  const servings = parseAmount(text);
  if (servings === null) return { servings, kcal: null, problem: 'Enter servings above 0.', foods: [] };
  if (box.items.length === 0) {
    const m = box.macros;
    if (!m) return { servings, kcal: null, problem: null, foods: [] };
    const by = (v: number | null) => (v === null ? null : round1(v * servings));
    const macros: MealMacros = servings === 1 ? m : { calories: m.calories === null ? null : Math.round(m.calories * servings), protein: by(m.protein), carbs: by(m.carbs), fat: by(m.fat) };
    // Typed label numbers (sugar, sodium...) go with the servings too.
    const label = box.meal?.label ? scaleLabel(box.meal.label, servings) : undefined;
    const tooMuch = label === null || MACRO_KEYS.some((k) => (macros[k] ?? 0) > MACRO_LIMITS[k]);
    return { servings, kcal: macros.calories === null ? null : Math.round(macros.calories), problem: tooMuch ? 'That is more than one meal can hold. Try fewer servings.' : null, foods: [], macros, ...(label ? { label } : {}) };
  }
  let kcal = 0;
  const foods: QuickItem[] = [];
  for (const i of box.items) {
    const quantity = parseFoodAmount(amountText(i.quantity * servings), gramsPerServingOf(i.servingLabel));
    const k = quantity === null ? 0 : scaleLoggedItem(i, quantity).kcal;
    if (quantity === null || itemTooLarge(k)) return { servings, kcal: null, problem: TOO_MUCH, foods: [] };
    kcal += k;
    foods.push({ versionId: i.versionId, servingLabel: i.servingLabel, quantity });
  }
  return { servings, kcal: Math.round(kcal), problem: null, foods };
}
