import { isNoSignal } from './network-failure';
import { removeRecipeBody } from './recipe-share-logic';
import { supabase } from './supabase';

/** A refused or failed call: `code` is the database's word for it (communityRecipeProblem reads it). */
export class RecipeShareError extends Error {
  constructor(
    readonly code: string,
    readonly noSignal: boolean,
  ) {
    super(code);
  }
}

const failed = (e: { message: string; code?: string }) => new RecipeShareError(e.message, isNoSignal(e));

/** What my recipe page needs to say whether it is shared. */
export type RecipeShare = {
  isSavedCopy: boolean;
  /** community_recipe_reshare_blocked: the coach removed it and nothing shared has changed since. */
  reshareBlocked: boolean;
  shares: { id: string; stopReason: 'owner' | 'coach' | 'deleted' | null; sourceUpdatedAt: string; sharedAt: string }[];
};

/**
 * Read apart from the recipe list, and only once sharing is switched on: the list never depends on the sharing tables.
 */
export async function fetchRecipeShare(userId: string, recipeId: string): Promise<RecipeShare> {
  const [recipe, shares, blocked] = await Promise.all([
    supabase.from('recipes').select('is_saved_copy').eq('id', recipeId).maybeSingle(),
    supabase.from('community_recipes').select('id, stop_reason, source_updated_at, shared_at').eq('recipe_id', recipeId).eq('author_id', userId),
    supabase.rpc('community_recipe_reshare_blocked', { p_recipe: recipeId }),
  ]);
  const error = recipe.error ?? shares.error ?? blocked.error;
  if (error) throw failed(error);
  return {
    isSavedCopy: recipe.data?.is_saved_copy === true,
    reshareBlocked: blocked.data === true,
    shares: (shares.data ?? []).map((s) => ({
      id: s.id,
      stopReason: s.stop_reason as RecipeShare['shares'][number]['stopReason'],
      sourceUpdatedAt: s.source_updated_at,
      sharedAt: s.shared_at,
    })),
  };
}

export async function fetchIsShared(userId: string, recipeId: string): Promise<boolean> {
  const { data, error } = await supabase.from('community_recipes').select('id').eq('recipe_id', recipeId).eq('author_id', userId).is('stopped_at', null).limit(1);
  if (error) throw failed(error);
  return (data ?? []).length > 0;
}

/** The words under "Remove this recipe?". Sharing is only looked at once it is switched on. */
export async function removeRecipeWords(on: boolean, userId: string, recipeId: string): Promise<string> {
  return removeRecipeBody(on && (await fetchIsShared(userId, recipeId).catch(() => false)));
}

export async function shareRecipe(recipeId: string, postId: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('share_community_recipe', { p_recipe: recipeId, p_post_id: postId, p_body: body.trim() });
  if (error) throw failed(error);
}

export async function updateSharedRecipe(shareId: string): Promise<void> {
  const { error } = await supabase.rpc('update_community_recipe', { p_id: shareId });
  if (error) throw failed(error);
}

export async function stopSharedRecipe(shareId: string): Promise<void> {
  const { error } = await supabase.rpc('stop_community_recipe', { p_id: shareId });
  if (error) throw failed(error);
}
