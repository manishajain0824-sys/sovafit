// Progress photos: reads and writes (supabase/migrations/20261214400000_progress_photos.sql). Every write goes through
// the database's functions; files live in the private progress-photos bucket and are only ever shown through
// short-lived signed links. After a delete or an opt-out the database returns the files, and the app removes them from
// Storage at once; any it could not remove (no signal) are found and removed the next time the screen opens.
import { reportPausedRefusal } from './access';
import { reportError } from './error-reporting';
import { isNetworkFailure } from './network-failure';
import {
  PROGRESS_PHOTO_BUCKET,
  PROGRESS_PHOTO_LINK_SECONDS,
  photoFolder,
  photoPaths,
  strayFiles,
  toPhotoError,
  type Angle,
  type ProgressPhoto,
  type ProgressPhotoError,
  shouldReportPhotoError,
} from './progress-photos-logic';
import { supabase } from './supabase';

const CONTENT_TYPE = { webp: 'image/webp', jpg: 'image/jpeg' } as const;

/** The friendly error, and the paused screen when the coach paused this account. */
function fail(e: unknown, step: string): ProgressPhotoError {
  const err = toPhotoError(e);
  if (err.code === 'paused') reportPausedRefusal();
  else if (shouldReportPhotoError(err.code, e)) reportError('photo', e, { feature: 'progress', step });
  return err;
}

export type PhotosRead = { consented: boolean; photos: ProgressPhoto[] };

/** Whether the client opted in, and their photos. */
export async function fetchProgressPhotos(workspaceId: string, userId: string): Promise<PhotosRead> {
  const [consent, photos] = await Promise.all([
    supabase.from('progress_photo_consents').select('consented_at').eq('workspace_id', workspaceId).eq('client_id', userId).maybeSingle(),
    supabase
      .from('progress_photos')
      .select('id, angle, taken_on, taken_at, photo_path, thumb_path')
      .eq('workspace_id', workspaceId)
      .eq('client_id', userId)
      .order('taken_on', { ascending: false }),
  ]);
  if (consent.error) throw fail(consent.error, 'read');
  if (photos.error) throw fail(photos.error, 'read');
  return {
    consented: consent.data !== null,
    photos: (photos.data ?? []).map((p) => ({
      id: p.id,
      angle: p.angle as Angle,
      takenOn: p.taken_on,
      takenAt: p.taken_at,
      photoPath: p.photo_path,
      thumbPath: p.thumb_path,
    })),
  };
}

/** For the paused screen (a paused client reads no rows): whether the caller is opted in or still has photos here. */
export async function hasProgressPhotos(workspaceId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('has_progress_photos', { p_workspace_id: workspaceId });
  if (error) throw fail(error, 'read');
  return data === true;
}

/** Removes files from the bucket. True when they are gone; never throws (left-overs are swept later). */
export async function removePhotoFiles(paths: readonly string[]): Promise<boolean> {
  if (paths.length === 0) return true;
  try {
    const { error } = await supabase.storage.from(PROGRESS_PHOTO_BUCKET).remove([...paths]);
    if (error && !isNetworkFailure(error)) reportError('photo', error, { feature: 'progress', step: 'remove' });
    return !error;
  } catch (e) {
    if (!isNetworkFailure(e)) reportError('photo', e, { feature: 'progress', step: 'remove' });
    return false;
  }
}

/** Removes files in the client's folder that no photo uses (older than STRAY_FILE_AGE_MS). Never throws. */
export async function sweepStrayPhotoFiles(workspaceId: string, userId: string, photos: readonly ProgressPhoto[], now = Date.now()): Promise<number> {
  const folder = photoFolder(workspaceId, userId);
  try {
    const { data, error } = await supabase.storage.from(PROGRESS_PHOTO_BUCKET).list(folder, { limit: 500 });
    if (error || !data) return 0;
    const stray = strayFiles(folder, data, photos, now);
    return stray.length > 0 && (await removePhotoFiles(stray)) ? stray.length : 0;
  } catch {
    return 0;
  }
}

/** Opts in (explicit, from the consent sheet). */
export async function turnOnProgressPhotos(workspaceId: string): Promise<void> {
  const { error } = await supabase.rpc('give_progress_photo_consent', { p_workspace_id: workspaceId });
  if (error) throw fail(error, 'consent');
}

/** Opts out: the database deletes every photo and returns their files, which are then removed from Storage. */
export async function turnOffProgressPhotos(workspaceId: string): Promise<{ filesRemoved: boolean }> {
  const { data, error } = await supabase.rpc('revoke_progress_photo_consent', { p_workspace_id: workspaceId });
  if (error) throw fail(error, 'revoke');
  return { filesRemoved: await removePhotoFiles(data ?? []) };
}

/** Deletes one photo, then removes its two files from Storage. */
export async function deleteProgressPhoto(id: string): Promise<{ filesRemoved: boolean }> {
  const { data, error } = await supabase.rpc('delete_progress_photo', { p_id: id });
  if (error) throw fail(error, 'delete');
  return { filesRemoved: await removePhotoFiles(data ?? []) };
}

async function upload(path: string, uri: string, contentType: string): Promise<void> {
  const body = await (await fetch(uri)).arrayBuffer();
  // upsert false: files are never overwritten (each photo has its own id; the bucket has no update policy).
  const { error } = await supabase.storage.from(PROGRESS_PHOTO_BUCKET).upload(path, body, { contentType, upsert: false });
  if (error) throw error;
}

export type NewPhoto = { id: string; fullUri: string; thumbUri: string; ext: 'webp' | 'jpg' };

/**
 * Uploads the photo and its thumbnail into the client's folder, then adds the photo. Nothing is queued: with no
 * signal it fails and nothing is kept. If the add is refused, the files just uploaded are removed again.
 */
export async function addProgressPhoto(
  workspaceId: string,
  userId: string,
  photo: NewPhoto,
  angle: Angle,
  takenOn: string,
  takenAt: Date = new Date(),
): Promise<void> {
  const paths = photoPaths(workspaceId, userId, photo.id, photo.ext);
  const uploaded: string[] = [];
  try {
    await upload(paths.photo, photo.fullUri, CONTENT_TYPE[photo.ext]);
    uploaded.push(paths.photo);
    await upload(paths.thumb, photo.thumbUri, CONTENT_TYPE[photo.ext]);
    uploaded.push(paths.thumb);
    const { error } = await supabase.rpc('add_progress_photo', {
      p_workspace_id: workspaceId,
      p_id: photo.id,
      p_angle: angle,
      p_taken_at: takenAt.toISOString(),
      p_taken_on: takenOn,
      p_ext: photo.ext,
    });
    if (error) throw error;
  } catch (e) {
    // Best effort: a refused or half-done add leaves no files behind (the sweep catches what this misses).
    void removePhotoFiles(uploaded);
    throw fail(e, 'add');
  }
}

/** Short-lived links (PROGRESS_PHOTO_LINK_SECONDS) by path. Missing ones are left out (the placeholder shows). */
export async function progressPhotoLinks(paths: readonly string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from(PROGRESS_PHOTO_BUCKET).createSignedUrls([...paths], PROGRESS_PHOTO_LINK_SECONDS);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const item of data) if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  return out;
}
