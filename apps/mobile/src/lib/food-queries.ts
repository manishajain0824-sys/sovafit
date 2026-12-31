// The PostgREST selects of the Add food lists. foods and food_versions have TWO foreign keys between them
// (food_versions_food_id_fkey: a version's food; foods_current_version_fk: a food's current version), so every embed
// between them must name its key or PostgREST answers PGRST201 (ambiguous). food-queries.db.test.ts runs both against
// a real local database (FOOD_DB_URL set).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

export const VERSION_COLUMNS = 'id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, micros, servings';

/** foods -> its current version (the foods_current_version_fk side). */
export const MY_FOODS_SELECT = `id, kind, created_at, owner_id, barcode, food_versions!foods_current_version_fk(${VERSION_COLUMNS})`;

/** foods saved for a barcode in the workspace -> current version (same key as My foods). */
export const BARCODE_FOODS_SELECT = `id, owner_id, owner_role, barcode, created_at, food_versions!foods_current_version_fk(${VERSION_COLUMNS})`;
/** A food someone shared for a barcode: the food and its current numbers. Nothing in the row says who shared it. */
export const COMMUNITY_FOOD_SELECT = `id, source_id, food_versions!foods_current_version_fk(${VERSION_COLUMNS})`;

/**
 * meal_items -> the version used -> its food (kind, deleted_at) -> that food's CURRENT version, so Recents re-log an edited
 * custom food at its new numbers and can leave deleted foods out. Both embeds name their key (see the note at the top).
 */
export const RECENT_FOODS_SELECT = `food_version_id, serving_label, quantity, created_at, food_versions(${VERSION_COLUMNS}, foods!food_versions_food_id_fkey(kind, source_id, deleted_at, food_versions!foods_current_version_fk(${VERSION_COLUMNS})))`;

/** food_favourites -> its food -> that food's current version (both embeds name their key, like the lists above). */
export const FAVOURITE_FOODS_SELECT = `serving_label, quantity, created_at, foods!food_favourites_food_id_fkey(kind, source_id, deleted_at, food_versions!foods_current_version_fk(${VERSION_COLUMNS}))`;

/** The foods a person scanned (scanned_foods), newest first: the food and its current version. */
export const SCANNED_FOODS_SELECT = `created_at, foods!scanned_foods_food_id_fkey(kind, source_id, deleted_at, food_versions!foods_current_version_fk(${VERSION_COLUMNS}))`;

/** food_versions by id -> the food's kind (for an ingredient list): the numbers and servings of the version a recipe line points at. */
export const VERSIONS_BY_ID_SELECT = `${VERSION_COLUMNS}, foods!food_versions_food_id_fkey(kind, source_id)`;

/** food_versions by id -> the food's newest version: which one Recent & frequent and Meals you logged add (versionToLog). */
export const NEWEST_VERSIONS_SELECT = 'id, kcal, protein_g, carbs_g, fat_g, servings, foods!food_versions_food_id_fkey(food_versions!foods_current_version_fk(id, kcal, protein_g, carbs_g, fat_g, servings))';

/** food_versions by id: the label numbers search_ref_foods leaves out. */
export const LABEL_NUMBERS_SELECT = 'id, sugar_g, sat_fat_g, sodium_mg, micros';

/**
 * meal_items -> its meal (when it was eaten) and the version used -> its food's id and whether it was deleted: Add food's
 * "Recent & frequent foods" and "Meals you logged". Small on purpose (up to 400 rows per open): no version numbers, the
 * logged numbers are on the item; a food's own version is read only when its row is opened.
 */
export const LOGGED_ITEMS_SELECT = `id, meal_id, position, name, serving_label, quantity, kcal, protein_g, carbs_g, fat_g, food_version_id, created_at, meals!meal_items_meal_id_fkey(eaten_at, eaten_on, meal_type), food_versions(food_id, foods!food_versions_food_id_fkey(deleted_at))`;

/** A meal's `updated_at` with its foods, read in one go: any food added or taken out later moves `updated_at` on. */
export const MEAL_SEEN_SELECT = 'updated_at, meal_items!meal_items_meal_id_fkey(id)';
export const readMealSeen = (db: SupabaseClient<Database>, id: string) => db.from('meals').select(MEAL_SEEN_SELECT).eq('id', id).limit(1, { referencedTable: 'meal_items' }).maybeSingle();

/** Deletes a meal only while it holds nothing (no name, note, photo or label number, and 0 in all four numbers, which is what
 * taking the last food out leaves) and nothing happened to it since `seen`: not even a food of 0 kcal came in (water). */
export const deleteZeroMeal = (db: SupabaseClient<Database>, id: string, seen: string) =>
  db
    .from('meals')
    .delete()
    .eq('id', id)
    .eq('updated_at', seen)
    .is('name', null)
    .eq('note', '')
    .is('photo_path', null)
    .eq('calories', 0)
    .eq('protein_g', 0)
    .eq('carbs_g', 0)
    .eq('fat_g', 0)
    .is('fiber_g', null)
    .is('sugar_g', null)
    .is('added_sugar_g', null)
    .is('sat_fat_g', null)
    .is('sodium_mg', null);

/** The meal an Undo may have emptied. A meal with foods in it stays, also when they are all 0 kcal (water, black coffee). */
export async function deleteMealIfEmpty(db: SupabaseClient<Database>, id: string) {
  const meal = await readMealSeen(db, id);
  // With the answer's HTTP status, as every other meal call (food-api.ts): the queue reads "signed out" from it.
  if (meal.error) return { ...meal.error, status: meal.status };
  if (!meal.data || meal.data.meal_items.length > 0) return null;
  const gone = await deleteZeroMeal(db, id, meal.data.updated_at);
  return gone.error && { ...gone.error, status: gone.status };
}
