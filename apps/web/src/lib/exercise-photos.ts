import { EXERCISE_OVERRIDE_PHOTO_BUCKET, isAlreadyUploaded, overridePhotoPath, overrideThumbPath, type OverridePicture } from '@caltracker/shared';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { PhotoError, compressPhoto } from '@/lib/image-resize';
import { exercisePhotoPath } from '@/lib/corrective-library';

/** The bucket takes WebP or JPEG up to 5 MB (20261121002000). compressPhoto always gives one of the two. */
export const EXERCISE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** A photo still over the bucket's 5 MB after shrinking (rare: a very detailed picture). */
export class PhotoTooLargeError extends PhotoError {}

/**
 * Prepares a photo for one of the coach's own exercises on the device (upright, at most 1600 px on the long edge) and
 * uploads it to custom/<workspace>/<exercise>/<uuid>.webp|jpg in the exercise-images bucket. Returns its path; the
 * caller then saves it on the exercise with setExercisePhotos (which checks the path on the server).
 *
 * Only the full photo is stored: the bucket's policy allows one file name shape (<uuid>.<ext>), and exercise photos
 * show at most ~300 px wide, so the 1600 px file is the one shown (no separate thumbnail). Over 5 MB (the bucket's
 * limit) it throws PhotoTooLargeError, which the screens show as a friendly message.
 */
export async function uploadExercisePhoto(workspaceId: string, exerciseId: string, file: File): Promise<string> {
  const c = await compressPhoto(file);
  if (c.full.size > EXERCISE_PHOTO_MAX_BYTES) throw new PhotoTooLargeError('That photo is too big.');
  const path = exercisePhotoPath(workspaceId, exerciseId, crypto.randomUUID(), c.ext);
  const supabase = createBrowserSupabase();
  const { error } = await supabase.storage.from('exercise-images').upload(path, c.full, { contentType: c.full.type, upsert: false });
  throwUploadError(error);
  return path;
}

/** Turns a failed upload into the error the screens show (the bucket's own limit answers 413 / 415). */
function throwUploadError(error: { message: string } | null): void {
  if (!error || isAlreadyUploaded(error)) return;
  const status = Number((error as { statusCode?: string | number }).statusCode ?? 0);
  if (status === 413 || /exceeded the maximum allowed size|payload too large/i.test(error.message)) throw new PhotoTooLargeError('That photo is too big.');
  throw new PhotoError("Couldn't upload the photo. Please try again.");
}

/**
 * The coach's own picture of a built-in exercise (boards EX1): same preparation as uploadExercisePhoto (upright, at
 * most 1600 px on the long edge) plus a small thumbnail for lists, both uploaded to the private
 * exercise-override-photos bucket as {workspace}/{exercise}/{id}.webp|jpg and {id}-thumb.webp|jpg. The caller saves
 * them with saveOverridePictures (which checks the paths on the server), or discards them on Cancel.
 */
export async function uploadOverridePicture(workspaceId: string, exerciseId: string, file: File): Promise<OverridePicture> {
  const c = await compressPhoto(file);
  if (c.full.size > EXERCISE_PHOTO_MAX_BYTES) throw new PhotoTooLargeError('That photo is too big.');
  const path = overridePhotoPath(workspaceId, exerciseId, crypto.randomUUID(), c.ext);
  const thumbPath = overrideThumbPath(path);
  const bucket = createBrowserSupabase().storage.from(EXERCISE_OVERRIDE_PHOTO_BUCKET);
  // Thumbnail first: a picture is only ever saved with both files there.
  throwUploadError((await bucket.upload(thumbPath, c.thumb, { contentType: c.thumb.type, upsert: false })).error);
  const full = await bucket.upload(path, c.full, { contentType: c.full.type, upsert: false });
  if (full.error && !isAlreadyUploaded(full.error)) await bucket.remove([thumbPath]).catch(() => undefined);
  throwUploadError(full.error);
  return { path, thumbPath };
}

/** Deletes pictures uploaded but never saved (Cancel, or a slot cleared before saving). Best effort, never throws. */
export async function discardOverridePictures(pictures: readonly OverridePicture[]): Promise<void> {
  const files = pictures.flatMap((p) => [p.path, p.thumbPath]);
  if (files.length === 0) return;
  await createBrowserSupabase().storage.from(EXERCISE_OVERRIDE_PHOTO_BUCKET).remove(files).then(() => undefined, () => undefined);
}

/** Public URL of a stored exercise photo. */
export function exercisePhotoUrl(path: string): string {
  return createBrowserSupabase().storage.from('exercise-images').getPublicUrl(path).data.publicUrl;
}
