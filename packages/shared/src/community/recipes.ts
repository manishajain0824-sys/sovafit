import { z } from 'zod';
import type { ColumnMicro, Nutrients } from '../nutrition/food-nutrients';
import { normalizeRecipeCategories } from '../nutrition/recipe-categories';
import { marksFromDb } from '../nutrition/recipe-marks';

// Recipes shared to the community (20261230500000 to 20261230500200). The group reads a frozen copy
// (community_recipes); this reads that row, says what the sharer's recipe page shows, and holds the words.

export const COACH_RECIPES_TAB = 'From coach';
export const COMMUNITY_RECIPES_TAB = 'Community';
/** The one list of the coach's recipes and members' shares (drawing v3; it replaces both tabs above on the phone). */
export const SHARED_RECIPES_TAB = 'Shared';
/** Shares per member in 24 hours; share_community_recipe enforces the same number. */
export const RECIPE_SHARE_DAILY_CAP = 10;

const num = z.number().finite().nonnegative();
const id = z.string().min(1);

const numbersRow = z.object({
  kcal: num,
  protein_g: num,
  carbs_g: num,
  fat_g: num,
  fiber_g: num,
  sugar_g: num,
  sat_fat_g: num,
  sodium_mg: num,
  micros: z.record(z.string(), z.number()),
});

const rowBase = {
  id,
  community_id: id,
  workspace_id: id,
  author_id: id,
  recipe_id: id,
  post_id: id,
  source_updated_at: id,
  shared_at: id,
  updated_at: id,
};

const LiveRow = z.object({
  ...rowBase,
  stop_reason: z.null(),
  name: z.string().min(1),
  description: z.string().nullable(),
  how_to: z.string(),
  how_to_marks: z.unknown(),
  categories: z.array(z.unknown()),
  yield_servings: num,
  cooked_weight_g: num.nullable(),
  prep_minutes: num.nullable(),
  cook_minutes: num.nullable(),
  photo_path: z.string().nullable(),
  photo_thumb_path: z.string().nullable(),
  photo_width: num.nullable(),
  photo_height: num.nullable(),
  ingredients: z.array(
    z.object({ food_version_id: id, name: z.string(), brand: z.string().nullable(), serving_label: z.string(), quantity: num, grams: num }),
  ),
  numbers: z.object({
    total_grams: num,
    grams_per_serving: num,
    unknown_nutrients: z.array(z.string()).nullable(),
    per_serving: numbersRow,
    per_100g: numbersRow,
  }),
});

const StoppedRow = z.object({ ...rowBase, stop_reason: z.enum(['owner', 'coach', 'deleted']), stopped_at: id });

type ShareBase = {
  id: string;
  communityId: string;
  workspaceId: string;
  authorId: string;
  recipeId: string;
  postId: string;
  sourceUpdatedAt: string;
  sharedAt: string;
  updatedAt: string;
};

export type LiveCommunityRecipe = ShareBase & {
  stopReason: null;
  name: string;
  description: string | null;
  howTo: string;
  howToMarks: ReturnType<typeof marksFromDb>;
  categories: ReturnType<typeof normalizeRecipeCategories>;
  yieldServings: number;
  cookedWeightG: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  photo: { path: string; thumbPath: string; width: number; height: number } | null;
  ingredients: { foodVersionId: string; name: string; brand: string | null; servingLabel: string; quantity: number; grams: number }[];
  totalGrams: number;
  gramsPerServing: number;
  perServing: Nutrients;
  per100g: Nutrients;
  /** What the recipe could not add up; null when it was made before that was recorded (a zero then means nothing). */
  unsureMicros: readonly string[] | null;
};

/** A share that ended: the copy is cleared; only its author and the coach can still read it. */
export type StoppedCommunityRecipe = ShareBase & { stopReason: 'owner' | 'coach' | 'deleted'; stoppedAt: string };

export type CommunityRecipe = LiveCommunityRecipe | StoppedCommunityRecipe;

const COLUMN_UNKNOWNS: readonly ColumnMicro[] = ['fiber', 'sugar', 'satFat', 'sodium'];

function nutrientsOf(row: z.infer<typeof numbersRow>, unknown: readonly string[]): Nutrients {
  const micros = { ...row.micros };
  if (unknown.includes('addedSugar')) delete micros.addedSugar;
  const blank = COLUMN_UNKNOWNS.filter((k) => unknown.includes(k));
  return {
    kcal: row.kcal,
    protein: row.protein_g,
    carbs: row.carbs_g,
    fat: row.fat_g,
    fiber: row.fiber_g,
    sugar: row.sugar_g,
    satFat: row.sat_fat_g,
    sodium: row.sodium_mg,
    micros,
    ...(blank.length > 0 ? { unknown: blank } : {}),
  };
}

function baseOf(r: z.infer<z.ZodObject<typeof rowBase>>): ShareBase {
  return {
    id: r.id,
    communityId: r.community_id,
    workspaceId: r.workspace_id,
    authorId: r.author_id,
    recipeId: r.recipe_id,
    postId: r.post_id,
    sourceUpdatedAt: r.source_updated_at,
    sharedAt: r.shared_at,
    updatedAt: r.updated_at,
  };
}

/** Reads a community_recipes row; null when it isn't one this version understands. */
export function parseCommunityRecipe(row: unknown): CommunityRecipe | null {
  const stopped = StoppedRow.safeParse(row);
  if (stopped.success) return { ...baseOf(stopped.data), stopReason: stopped.data.stop_reason, stoppedAt: stopped.data.stopped_at };
  const live = LiveRow.safeParse(row);
  if (!live.success) return null;
  const r = live.data;
  const unknown = r.numbers.unknown_nutrients ?? [];
  return {
    ...baseOf(r),
    stopReason: null,
    name: r.name,
    description: r.description,
    howTo: r.how_to,
    howToMarks: marksFromDb(r.how_to, r.how_to_marks),
    categories: normalizeRecipeCategories(r.categories),
    yieldServings: r.yield_servings,
    cookedWeightG: r.cooked_weight_g,
    prepMinutes: r.prep_minutes,
    cookMinutes: r.cook_minutes,
    photo:
      r.photo_path !== null && r.photo_thumb_path !== null && r.photo_width !== null && r.photo_height !== null
        ? { path: r.photo_path, thumbPath: r.photo_thumb_path, width: r.photo_width, height: r.photo_height }
        : null,
    ingredients: r.ingredients.map((i) => ({
      foodVersionId: i.food_version_id,
      name: i.name,
      brand: i.brand,
      servingLabel: i.serving_label,
      quantity: i.quantity,
      grams: i.grams,
    })),
    totalGrams: r.numbers.total_grams,
    gramsPerServing: r.numbers.grams_per_serving,
    perServing: nutrientsOf(r.numbers.per_serving, unknown),
    per100g: nutrientsOf(r.numbers.per_100g, unknown),
    unsureMicros: r.numbers.unknown_nutrients,
  };
}

/**
 * Whether sharing recipes is switched on, from the app_config row (ios_min_build, community_recipes_min_build): the
 * same rule as share_community_recipe. Off unless the answer is clearly yes.
 */
export function communityRecipesOn(row: unknown): boolean {
  if (typeof row !== 'object' || row === null) return false;
  const r = row as Record<string, unknown>;
  const min = r.ios_min_build;
  const need = r.community_recipes_min_build;
  return typeof min === 'number' && typeof need === 'number' && need > 0 && min >= need;
}

/**
 * What the sharer's own recipe page shows: no share button (a copy saved from someone), "Share to community",
 * "Shared", "Your group sees the earlier version", or the coach removed it (before and after they change it).
 */
export type RecipeShareState = 'saved_copy' | 'not_shared' | 'shared' | 'changed' | 'removed' | 'removed_can_share';

type ShareRecord = { stopReason: CommunityRecipe['stopReason']; sourceUpdatedAt: string; sharedAt: string };

/**
 * `shares` are the author's own rows for this recipe. A shared recipe counts as changed when it was saved after the
 * copy was made. `reshareBlocked` is community_recipe_reshare_blocked() for it: after a coach removal the database
 * compares the shared fields, so a save that changes none of them (or only the notes) stays removed. `share` is the
 * row the screen acts on (the live one, or the removed one).
 */
export function recipeShareState<S extends ShareRecord>(
  recipe: { updatedAt: string; isSavedCopy: boolean; reshareBlocked: boolean },
  shares: readonly S[],
): { state: RecipeShareState; share: S | null } {
  if (recipe.isSavedCopy) return { state: 'saved_copy', share: null };
  const changedSince = (s: S) => Date.parse(recipe.updatedAt) > Date.parse(s.sourceUpdatedAt);
  const live = shares.find((s) => s.stopReason === null);
  if (live) return { state: changedSince(live) ? 'changed' : 'shared', share: live };
  const removed = recipe.reshareBlocked ? shares.find((s) => s.stopReason === 'coach') : undefined;
  if (removed) return { state: 'removed', share: removed };
  const last = [...shares].sort((a, b) => Date.parse(b.sharedAt) - Date.parse(a.sharedAt))[0];
  if (last?.stopReason === 'coach') return { state: 'removed_can_share', share: last };
  return { state: 'not_shared', share: null };
}

const FROM_COMMUNITY = 'From your community';

/** The name line on a saved copy, as recipe_source_line words it: no name once the sharer can't be seen. */
export function recipeSourceLine(name: string | null | undefined): string {
  const who = name?.trim();
  return !who || who === 'Former member' ? FROM_COMMUNITY : `Shared by ${who}`;
}

/** The name line on a card in the Community tab. */
export function communityRecipeByLine({ authorId, me, name }: { authorId: string; me: string; name: string | null | undefined }): string {
  return authorId === me ? 'Your recipe' : recipeSourceLine(name);
}

/** The tag on a member's recipe in the Shared list and on its page (drawing v3). */
export function communityRecipeTag({ authorId, me, name }: { authorId: string; me: string; name: string | null | undefined }): { kind: 'you' | 'member'; label: string } {
  return authorId === me ? { kind: 'you', label: 'You' } : { kind: 'member', label: name?.trim() || 'Former member' };
}

export type CommunityRecipeAction = 'share' | 'update' | 'stop' | 'save';

export type CommunityRecipeProblem = {
  /** What to show; null when reloading the screen says it (it is already shared). */
  message: string | null;
  /** The screen's share state is out of date: load it again. */
  refresh: boolean;
  /** The id made on the phone is taken: make a new one before trying again. */
  newId: boolean;
};

const FAILED: Record<CommunityRecipeAction, string> = {
  share: 'Couldn’t share the recipe. Nothing was shared.',
  update: 'Couldn’t update the shared recipe. Please try again.',
  stop: 'Couldn’t stop sharing. It is still shared.',
  save: 'Couldn’t save the recipe. Please try again.',
};

/** The words for a refused or failed call; `error` is the database's error message (its code). */
export function communityRecipeProblem(action: CommunityRecipeAction, error: string): CommunityRecipeProblem {
  const problem = (message: string | null, refresh = false, newId = false) => ({ message, refresh, newId });
  switch (error) {
    case 'already_shared':
      return problem(null, true);
    case 'removed_by_coach':
      return problem('Your coach removed this from Shared. You can share it again after you change it.', true);
    case 'share_limit':
      return problem(`You can share ${RECIPE_SHARE_DAILY_CAP} recipes a day.`);
    case 'not_shared':
      return problem('This recipe is no longer shared', true);
    case 'post_id_used':
    case 'id_used':
      return problem(FAILED[action], false, true);
    // cannot_share, sharing_off, no signal and anything else: no words of their own are drawn.
    default:
      return problem(FAILED[action]);
  }
}
