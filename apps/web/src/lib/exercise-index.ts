import type { SupabaseClient } from '@supabase/supabase-js';
import { ownExerciseImages } from '@caltracker/shared';
import { loadOverridePictures } from '@/lib/exercise-override-photos';
import { EXERCISE_INDEX_COLUMNS, exerciseIndexRowFromDb, type Database, type ExerciseIndexRow } from '@caltracker/shared';

export type LoadedExerciseIndex = { index: ExerciseIndexRow[]; favourites: string[]; recent: string[] };

const PAGE = 1000; // PostgREST returns at most 1,000 rows per request

// A backstop only: changes the app makes itself call invalidateExerciseIndex().
export const CACHE_MS = 60 * 1000;
let cache: { at: number; userId: string | null; workspaceId: string; value: Promise<LoadedExerciseIndex> } | null = null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Forget the cached index (after a custom exercise or a workout changes). */
export function invalidateExerciseIndex(): void {
  cache = null;
}

/**
 * Like `fetchExerciseIndex`, but reuses a result for the same user and workspace younger than a minute so dialogs
 * don't refetch. `workspaceId` is the coach's workspace from requireCoach.
 */
export async function loadExerciseIndex(supabase: SupabaseClient<Database>, workspaceId: string): Promise<LoadedExerciseIndex> {
  // It goes into a PostgREST filter, so only ever a uuid.
  if (!UUID.test(workspaceId)) throw new Error('Could not load exercises: bad workspace id');
  // getSession reads the stored session (no network call).
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id ?? null;
  if (cache && cache.userId === userId && cache.workspaceId === workspaceId && Date.now() - cache.at < CACHE_MS) {
    return cache.value;
  }
  const value = fetchExerciseIndex(supabase, workspaceId);
  const entry = { at: Date.now(), userId, workspaceId, value };
  cache = entry;
  // A failed load must not be remembered.
  value.catch(() => {
    if (cache === entry) cache = null;
  });
  return value;
}

/** Keep the cached favourites in step with a star the coach just set. */
export function rememberFavourite(id: string, on: boolean): void {
  const current = cache;
  if (!current) return;
  current.value = current.value.then((v) => ({
    ...v,
    favourites: on ? [...new Set([...v.favourites, id])] : v.favourites.filter((f) => f !== id),
  }));
}

/**
 * Built-in exercises plus this workspace's own, the coach's favourites and their 20 most recent. The workspace
 * filter is needed on top of RLS: exercises_select lets any member read a workspace's exercises, so a coach who is
 * also someone's client would otherwise see that other workspace's custom exercises too.
 */
async function fetchExerciseIndex(supabase: SupabaseClient<Database>, workspaceId: string): Promise<LoadedExerciseIndex> {
  const index: ExerciseIndexRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('exercises')
      .select(EXERCISE_INDEX_COLUMNS)
      .or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`)
      .order('name', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not load exercises: ${error.message}`);
    // Only pictures the coach site may show (ownExerciseImages): a row without one shows the placeholder.
    for (const e of data) index.push({ ...exerciseIndexRowFromDb(e), imagePath: ownExerciseImages(e.image_paths)[0] ?? null });
    if (data.length < PAGE) break;
  }

  const [fav, rec, own] = await Promise.all([
    supabase.from('exercise_favorites').select('exercise_id'),
    supabase.rpc('recent_exercises_for_coach', { p_limit: 20 }),
    // The coach's own pictures of built-ins (board EX1) replace the illustration in every list of their workspace.
    loadOverridePictures(supabase, workspaceId),
  ]);
  for (const row of index) {
    const thumb = own.get(row.id)?.[0]?.thumbUrl;
    if (thumb) row.thumbUrl = thumb;
  }
  if (fav.error) throw new Error(`Could not load favourites: ${fav.error.message}`);
  if (rec.error) throw new Error(`Could not load recent exercises: ${rec.error.message}`);
  return {
    index,
    favourites: fav.data.map((r) => r.exercise_id),
    recent: rec.data.map((r) => r.exercise_id),
  };
}

/** Public URL of a stored exercise photo. */
export function exerciseImageUrl(supabase: SupabaseClient<Database>, path: string): string {
  return supabase.storage.from('exercise-images').getPublicUrl(path).data.publicUrl;
}

/** The picture a list row shows: the coach's own thumbnail, else our illustration, else none (placeholder). */
export function rowImageSrc(row: Pick<ExerciseIndexRow, 'imagePath' | 'thumbUrl'>, imageUrl: (path: string) => string): string | null {
  return row.thumbUrl ?? (row.imagePath ? imageUrl(row.imagePath) : null);
}

export type ExerciseDetail = {
  imagePaths: string[];
  instructions: string[];
  /** The coach's own pictures in this workspace (signed links, start then end). They replace imagePaths when there are any. */
  pictureUrls: string[];
};

/** The parts of an exercise that only the preview needs. */
export async function loadExerciseDetail(supabase: SupabaseClient<Database>, id: string, workspaceId: string): Promise<ExerciseDetail> {
  const [{ data, error }, own] = await Promise.all([
    supabase.from('exercises').select('image_paths, instructions').eq('id', id).single(),
    loadOverridePictures(supabase, workspaceId, [id]),
  ]);
  if (error) throw new Error(`Could not load exercise: ${error.message}`);
  return { imagePaths: ownExerciseImages(data.image_paths), instructions: data.instructions, pictureUrls: (own.get(id) ?? []).map((p) => p.url) };
}
