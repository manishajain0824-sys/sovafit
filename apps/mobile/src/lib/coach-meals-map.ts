// Rows from the server as the phone keeps them: the coach's shared meals and the client's meal history. Pure, so the
// mapping is unit tested without a Supabase client.
import { LABEL_KEYS, completeLabel, isEmptyMeal, nutrientsOf, sumNutrients, type CoachMeal, type Database, type HistoryMeal, type LabelFields, type NutrientSum } from '@caltracker/shared';

type CoachMealRow = Database['public']['Tables']['coach_meals']['Row'];
type MealRow = Database['public']['Tables']['meals']['Row'];

export const COACH_MEAL_COLUMNS =
  'id, name, calories, protein_g, carbs_g, fat_g, ingredients, how_to, photo_path, photo_thumb_path, photo_width, photo_height, updated_at';
export const HISTORY_COLUMNS = 'id, eaten_on, eaten_at, created_at, meal_type, name, note, calories, protein_g, carbs_g, fat_g, sugar_g, added_sugar_g, fiber_g, sat_fat_g, sodium_mg, photo_path, photo_thumb_path, coach_meal_id, meal_items(position, sugar_g, added_sugar_g, fiber_g, sat_fat_g, sodium_mg)';

// numeric columns can arrive as strings
const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

export function toCoachMeal(
  r: Pick<CoachMealRow, 'id' | 'name' | 'calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'ingredients' | 'how_to' | 'photo_path' | 'photo_thumb_path' | 'photo_width' | 'photo_height' | 'updated_at'>,
): CoachMeal {
  return {
    id: r.id,
    name: r.name,
    macros: { calories: num(r.calories), protein: num(r.protein_g), carbs: num(r.carbs_g), fat: num(r.fat_g) },
    ingredients: r.ingredients,
    howTo: r.how_to,
    photo:
      r.photo_path && r.photo_thumb_path
        ? { path: r.photo_path, thumbPath: r.photo_thumb_path, width: r.photo_width ?? 0, height: r.photo_height ?? 0 }
        : null,
    updatedAt: r.updated_at,
  };
}

export type LabelRow = Partial<Pick<MealRow, 'sugar_g' | 'added_sugar_g' | 'fiber_g' | 'sat_fat_g' | 'sodium_mg'>>;

/** The label numbers a meal was saved with; undefined when it has none. */
export function labelOf(r: LabelRow): LabelFields | undefined {
  const all = { sugar: r.sugar_g, addedSugar: r.added_sugar_g, fiber: r.fiber_g, satFat: r.sat_fat_g, sodium: r.sodium_mg };
  const out: LabelFields = {};
  for (const k of LABEL_KEYS) {
    const v = num(all[k] ?? null);
    if (v !== null) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The five numbers of a meal: its foods added up (so a food that misses one is noticed), else the ones typed on the meal. */
export function nutrientsOfRow(r: LabelRow, items: readonly LabelRow[]): NutrientSum {
  return items.length > 0 ? sumNutrients(items.map((i) => nutrientsOf(labelOf(i)))) : nutrientsOf(labelOf(r));
}

export function toHistoryMeal(
  r: Pick<MealRow, 'id' | 'eaten_on' | 'eaten_at' | 'name' | 'calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'photo_path' | 'photo_thumb_path' | 'coach_meal_id'> & LabelRow & {
    note?: string;
    created_at?: string;
    meal_type?: string | null;
    meal_items?: readonly (LabelRow & { position?: number })[];
  },
): HistoryMeal {
  const macros = { calories: num(r.calories), protein: num(r.protein_g), carbs: num(r.carbs_g), fat: num(r.fat_g) };
  // Known empty only when read with its note and foods (the strip leaves out an emptied meal on days not loaded).
  const empty =
    r.meal_items !== undefined && r.note !== undefined
      ? isEmptyMeal({ macros, foodCount: r.meal_items.length, hasPhoto: r.photo_path !== null, name: r.name, note: r.note })
      : undefined;
  // A meal of foods passes on only what every food knows: the copy has no foods, so it can't say that a sum is partial.
  const label = r.meal_items ? completeLabel(nutrientsOfRow(r, r.meal_items)) : undefined;
  return {
    id: r.id,
    eatenOn: r.eaten_on,
    eatenAt: r.eaten_at,
    ...(r.created_at !== undefined ? { loggedAt: r.created_at } : {}),
    ...(r.meal_type !== undefined ? { mealType: r.meal_type } : {}),
    name: r.name,
    macros,
    hasPhoto: r.photo_path !== null,
    coachMealId: r.coach_meal_id,
    thumbPath: r.photo_thumb_path,
    ...(empty === undefined ? {} : { empty }),
    ...(label ? { label } : {}),
  };
}
