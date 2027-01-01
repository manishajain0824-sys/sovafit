import { BuildMealPlanArgs, buildMealDraft, foodIngredients, type MealIngredient, type MealPlanSlot, type MealSource } from '@caltracker/shared';
import type { MealClientInfo, MealReads, SovaMealDraft } from '../meal';
import { JORDAN } from './fixtures';

// Made-up recipes, foods and clients for the meal plan skill's tests and its scored set. No real person or data.

const dish = (n: number, name: string, kcal: number, macros: [number, number, number], slots: MealPlanSlot[], ingredients: MealIngredient[] | null | string[]): MealSource => ({
  kind: 'recipe',
  id: `2e000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
  versionId: `2f000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
  name,
  serving: '1 serving',
  kcal,
  protein: macros[0],
  carbs: macros[1],
  fat: macros[2],
  slots,
  ingredients: ingredients?.map((i) => (typeof i === 'string' ? { name: i, packaged: false } : i)) ?? null,
});
export const OATS = dish(1, 'Overnight oats with berries', 480, [24, 62, 14], ['Breakfast'], ['Rolled oats', 'Milk', 'Blueberries']);
export const EGGS = dish(2, 'Scrambled eggs and spinach', 420, [30, 20, 24], ['Breakfast'], ['Eggs', 'Spinach', 'Bread']);
export const RICE_BOWL = dish(3, 'Chicken and rice bowl', 620, [48, 70, 14], ['Lunch'], ['Chicken breast', 'Rice', 'Broccoli']);
export const LENTIL = dish(4, 'Lentil soup', 540, [30, 78, 10], ['Lunch'], ['Lentils', 'Carrots', 'Onion']);
export const SALMON = dish(5, 'Salmon, potatoes and greens', 740, [50, 62, 30], ['Dinner'], ['Salmon', 'Potatoes', 'Green beans']);
export const BEEF = dish(6, 'Beef and vegetable stir fry', 700, [46, 60, 28], ['Dinner'], ['Beef', 'Peppers', 'Rice']);
export const TOFU = dish(7, 'Tofu curry with rice', 660, [30, 84, 22], ['Dinner'], ['Tofu', 'Coconut milk', 'Rice']);
export const CHILI = dish(8, 'Turkey chili', 690, [52, 58, 24], ['Dinner'], ['Turkey mince', 'Kidney beans', 'Tomatoes']);
export const YOGURT = dish(9, 'Greek yogurt and honey', 220, [18, 26, 4], ['Snack'], ['Greek yogurt', 'Honey']);
/** No ingredients were written down for it. */
export const BITES = dish(10, 'House energy bites', 240, [8, 28, 11], ['Snack'], null);
export const SATAY = dish(11, 'Chicken satay', 690, [45, 40, 38], ['Dinner'], ['Chicken', 'Peanut butter']);
export const RECIPES: readonly MealSource[] = [OATS, EGGS, RICE_BOWL, LENTIL, SALMON, BEEF, TOFU, CHILI, YOGURT];

const food = (n: number, name: string, serving: string, kcal: number): MealSource => ({ ...dish(50 + n, name, kcal, [6, 18, 9], [], null), kind: 'food', serving, ingredients: foodIngredients(name, false) });
export const TRAIL_MIX = food(1, 'Trail mix', '40 g', 190);
export const BANANA = food(2, 'Banana', '1 medium', 105);
const FOODS = [TRAIL_MIX, BANANA];

export const NO_NOTES = { diet: [], cannotEat: [], leaveOut: [], own: [], leaveOutOwn: [] };
export const clientInfo = (clientId: string, more: Partial<MealClientInfo> = {}): MealClientInfo => ({ clientId, minCalories: 1200, notes: NO_NOTES, runs: [], mark: `mark-${clientId}`, ...more });
export const CUT = { assignmentId: '3a000000-0000-4000-8000-000000000001', planId: '3b000000-0000-4000-8000-000000000001', name: 'Cut, phase 1', startsOn: '2026-12-14', endsOn: '2027-02-14' };

export const fakeMealReads = (more: Partial<MealReads> = {}): MealReads => ({
  recipes: () => Promise.resolve([...RECIPES]),
  foods: (names) => Promise.resolve(names.flatMap((asked) => FOODS.filter((f) => f.name.toLowerCase().includes(asked.toLowerCase())).map((source) => ({ asked, source })))),
  clients: (ids) => Promise.resolve(ids.map((id) => clientInfo(id))),
  lastTrained: () => Promise.resolve(new Map()),
  ...more,
});

export const PLAN_ID = '00000000-0000-4002-8000-000000000001';
export const PLAN_ARGS = { name: 'Lean and steady', client_ids: [JORDAN.id], calories: 2200, repeats_weeks: 2, meals_per_day: 4, leave_out: ['peanuts'], note: 'Drink water with every meal.' };
/** A first draft for Jordan Park, as Sova would have left it. */
export function leanDraft(more: Partial<SovaMealDraft> = {}, args: Record<string, unknown> = {}, all: readonly MealSource[] = [...RECIPES, ...FOODS]): SovaMealDraft {
  const made = buildMealDraft(BuildMealPlanArgs.parse({ ...PLAN_ARGS, ...args }), all);
  if (!made.ok) throw new Error(made.problems.join('\n'));
  return { plan: made.draft, id: PLAN_ID, clients: [JORDAN], info: [clientInfo(JORDAN.id)], pending: [], revised: false, tainted: false, ...more };
}
