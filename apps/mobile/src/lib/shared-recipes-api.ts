import { RECIPE_PHOTO_BUCKET, coachMealPhotoPaths, memberName, parseCommunityRecipe, type LiveCommunityRecipe, type ReportReason } from '@caltracker/shared';
import { randomUUID } from 'expo-crypto';
import { RecipeShareError } from './community-recipes-api';
import { isNoSignal } from './network-failure';
import { supabase } from './supabase';

/** A member's live share with the sharer's name. */
export type SharedRecipe = LiveCommunityRecipe & { authorName: string };

/** My saved copies: the copy's recipe id by the share it came from. */
export type SavedCopies = Readonly<Record<string, string>>;

const failed = (e: { message: string; code?: string }) => new RecipeShareError(e.message, isNoSignal(e));

async function savedCopies(me: string): Promise<SavedCopies> {
  const { data, error } = await supabase.from('recipes').select('id, saved_from_share_id').eq('owner_id', me).is('deleted_at', null).not('saved_from_share_id', 'is', null);
  if (error) throw failed(error);
  return Object.fromEntries((data ?? []).map((r) => [r.saved_from_share_id as string, r.id]));
}

async function named(rows: unknown[]): Promise<SharedRecipe[]> {
  const live = rows.flatMap((r) => {
    const s = parseCommunityRecipe(r);
    return s && s.stopReason === null ? [s] : [];
  });
  if (live.length === 0) return [];
  const { data, error } = await supabase.from('community_profiles').select('id, first_name, last_name').in('id', [...new Set(live.map((s) => s.authorId))]);
  if (error) throw failed(error);
  const names = new Map((data ?? []).map((p) => [p.id, memberName({ firstName: p.first_name, lastName: p.last_name })]));
  return live.map((s) => ({ ...s, authorName: names.get(s.authorId) ?? memberName(null) }));
}

/** Every live share of my community I may see (the database leaves out blocked and removed members), newest first. */
export async function fetchSharedRecipes(communityId: string, me: string): Promise<{ shares: SharedRecipe[]; copies: SavedCopies }> {
  const [rows, copies] = await Promise.all([
    supabase.from('community_recipes').select('*').eq('community_id', communityId).is('stopped_at', null).order('shared_at', { ascending: false }),
    savedCopies(me),
  ]);
  if (rows.error) throw failed(rows.error);
  return { shares: await named(rows.data ?? []), copies };
}

/** One share; null once it is no longer shared (or I may not see it). */
export async function fetchSharedRecipe(shareId: string, me: string): Promise<{ share: SharedRecipe | null; copyId: string | null }> {
  const [row, copies] = await Promise.all([supabase.from('community_recipes').select('*').eq('id', shareId).is('stopped_at', null).maybeSingle(), savedCopies(me)]);
  if (row.error) throw failed(row.error);
  const [share] = await named(row.data ? [row.data] : []);
  return { share: share ?? null, copyId: copies[shareId] ?? null };
}

/**
 * Saves my own copy: the photo is first copied to a file of the new recipe (the sharer's file goes when they stop
 * sharing), then the database makes the recipe from the shared version. Returns the copy's id.
 */
export async function saveSharedRecipe(share: Pick<LiveCommunityRecipe, 'id' | 'workspaceId' | 'photo'>, newId: string): Promise<string> {
  let photo: { path: string; thumb_path: string } | null = null;
  if (share.photo) {
    const ext = share.photo.path.endsWith('.jpg') ? 'jpg' : 'webp';
    const paths = coachMealPhotoPaths(share.workspaceId, newId, randomUUID(), ext);
    for (const [from, to] of [[share.photo.path, paths.path], [share.photo.thumbPath, paths.thumbPath]] as const) {
      const { error } = await supabase.storage.from(RECIPE_PHOTO_BUCKET).copy(from, to);
      if (error) throw new RecipeShareError('photo', isNoSignal(error));
    }
    photo = { path: paths.path, thumb_path: paths.thumbPath };
  }
  const { data, error } = await supabase.rpc('save_community_recipe', { p_share_id: share.id, p_new_id: newId, ...(photo ? { p_photo: photo } : {}) });
  if (error) throw failed(error);
  return (data as { recipe_id: string }).recipe_id;
}

export async function reportSharedRecipe(shareId: string, reason: ReportReason): Promise<void> {
  const { error } = await supabase.rpc('report_community_recipe', { p_share: shareId, p_reason: reason });
  if (error) throw failed(error);
}

/** "Shared by <name>" or "From your community" on a saved copy; null for an ordinary recipe. */
export async function fetchSourceLine(recipeId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('recipe_source_line', { p_recipe: recipeId });
  if (error) throw failed(error);
  return data ?? null;
}
