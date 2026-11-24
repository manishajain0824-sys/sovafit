import type { SupabaseClient } from '@supabase/supabase-js';
import {
  EXERCISE_OVERRIDE_PHOTO_BUCKET,
  OVERRIDE_PICTURE_COLUMNS,
  overridePictures,
  type Database,
  type OverridePicture,
  type OverridePictureColumns,
} from '@caltracker/shared';

/** How long a signed picture link works. Pages render fresh and the library cache lives a minute, so an hour is plenty. */
const SIGNED_URL_SECONDS = 60 * 60;

/** A coach's own picture of a built-in exercise, ready to show (signed links; the bucket is private). */
export type SignedOverridePicture = OverridePicture & { url: string; thumbUrl: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Signs every picture of the given override rows in one request, by exercise id. A picture whose link can't be made
 * (file gone, no access) is left out, so the screen falls back to CalTracker's illustration instead of a broken image.
 */
export async function signOverridePictures(
  supabase: SupabaseClient<Database>,
  rows: readonly (OverridePictureColumns & { exercise_id: string })[],
): Promise<Map<string, SignedOverridePicture[]>> {
  const out = new Map<string, SignedOverridePicture[]>();
  const pictures = rows.map((r) => [r.exercise_id, overridePictures(r)] as const).filter(([, p]) => p.length > 0);
  const paths = pictures.flatMap(([, ps]) => ps.flatMap((p) => [p.path, p.thumbPath]));
  if (paths.length === 0) return out;
  const { data, error } = await supabase.storage.from(EXERCISE_OVERRIDE_PHOTO_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error || !data) return out; // illustrations instead
  const url = new Map(data.flatMap((d) => (d.path && d.signedUrl && !d.error ? [[d.path, d.signedUrl] as const] : [])));
  for (const [exerciseId, ps] of pictures) {
    const signed = ps.flatMap((p) => {
      const full = url.get(p.path);
      const thumb = url.get(p.thumbPath);
      return full && thumb ? [{ ...p, url: full, thumbUrl: thumb }] : [];
    });
    if (signed.length > 0) out.set(exerciseId, signed);
  }
  return out;
}

/**
 * The coach's own pictures in this workspace, signed, by exercise id: every exercise that has some, or only the given
 * ones. The workspace filter matters on top of RLS (a coach who is also someone's client could read that override too).
 */
export async function loadOverridePictures(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  exerciseIds?: readonly string[],
): Promise<Map<string, SignedOverridePicture[]>> {
  if (!UUID.test(workspaceId)) return new Map();
  if (exerciseIds && exerciseIds.length === 0) return new Map();
  try {
    return await fetchOverridePictures(supabase, workspaceId, exerciseIds);
  } catch {
    return new Map(); // illustrations instead: never fail a page over the coach's pictures
  }
}

async function fetchOverridePictures(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  exerciseIds?: readonly string[],
): Promise<Map<string, SignedOverridePicture[]>> {
  let query = supabase
    .from('exercise_overrides')
    .select(`exercise_id, ${OVERRIDE_PICTURE_COLUMNS}` as const)
    .eq('workspace_id', workspaceId)
    .not('start_photo_path', 'is', null);
  if (exerciseIds) query = query.in('exercise_id', [...exerciseIds]);
  const { data, error } = await query;
  if (error || !data) return new Map();
  return signOverridePictures(supabase, data);
}
