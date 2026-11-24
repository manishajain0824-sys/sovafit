/**
 * A coach's own pictures for a built-in exercise (boards EX1/EX2, migration 20261124000100): up to 2 (the start
 * position and an optional end position), stored on the workspace's exercise override and shown everywhere in that
 * workspace instead of CalTracker's illustrations. Never seen by other workspaces.
 *
 * Files live in the PRIVATE exercise-override-photos bucket, two per picture, always the same format:
 *   {workspace}/{exercise}/{picture id}.webp|jpg  and  {workspace}/{exercise}/{picture id}-thumb.webp|jpg
 * Apps show them through signed links (the bucket is not public). Pure functions; unit tested.
 */

export const EXERCISE_OVERRIDE_PHOTO_BUCKET = 'exercise-override-photos';
export const MAX_OVERRIDE_PICTURES = 2;
/** The override columns to select with a row (PostgREST select list). */
export const OVERRIDE_PICTURE_COLUMNS = 'start_photo_path, start_thumb_path, end_photo_path, end_thumb_path';

export type OverridePhotoExt = 'webp' | 'jpg';
/** One picture: the full photo (at most 1600 px) and its small thumbnail for lists. */
export type OverridePicture = { path: string; thumbPath: string };
/** The picture columns of an exercise_overrides row (any may be missing on an older select). */
export type OverridePictureColumns = {
  start_photo_path?: string | null;
  start_thumb_path?: string | null;
  end_photo_path?: string | null;
  end_thumb_path?: string | null;
};

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_RE = new RegExp(`^${UUID}$`);
const PHOTO_RE = new RegExp(`^(${UUID})/(${UUID})/(${UUID})\\.(webp|jpg)$`);

/** Where a new picture goes: {workspace}/{exercise}/{picture id}.{ext}. */
export function overridePhotoPath(workspaceId: string, exerciseId: string, pictureId: string, ext: OverridePhotoExt): string {
  return `${workspaceId.toLowerCase()}/${exerciseId.toLowerCase()}/${pictureId.toLowerCase()}.${ext}`;
}

/** The thumbnail of a picture: the same name with -thumb, same format. */
export function overrideThumbPath(photoPath: string): string {
  return photoPath.replace(/\.(webp|jpg)$/, '-thumb.$1');
}

/** True for a full picture path in this workspace's folder for this exercise (what the database accepts). */
export function isOverridePhotoPath(path: string, workspaceId: string, exerciseId: string): boolean {
  const m = PHOTO_RE.exec(path);
  return m !== null && UUID_RE.test(workspaceId) && UUID_RE.test(exerciseId) && m[1] === workspaceId.toLowerCase() && m[2] === exerciseId.toLowerCase();
}

/**
 * The coach's pictures on an override row, in order (start, then end). A half-written pair is skipped, and an end
 * picture without a start picture becomes the only one. Empty when the coach uses the default pictures.
 */
export function overridePictures(row: OverridePictureColumns | null | undefined): OverridePicture[] {
  if (!row) return [];
  const out: OverridePicture[] = [];
  if (row.start_photo_path && row.start_thumb_path) out.push({ path: row.start_photo_path, thumbPath: row.start_thumb_path });
  if (row.end_photo_path && row.end_thumb_path) out.push({ path: row.end_photo_path, thumbPath: row.end_thumb_path });
  return out;
}

/** The columns to write for a set of pictures (missing ones cleared). */
export function overridePictureColumns(pictures: readonly OverridePicture[]): Required<OverridePictureColumns> {
  const [start, end] = pictures;
  return {
    start_photo_path: start?.path ?? null,
    start_thumb_path: start?.thumbPath ?? null,
    end_photo_path: end?.path ?? null,
    end_thumb_path: end?.thumbPath ?? null,
  };
}

/**
 * Checks pictures sent by the browser before saving: at most 2, each a full path in this workspace's folder for this
 * exercise with its own thumbnail, no repeats. Null when anything is off.
 */
export function parseOverridePictures(input: unknown, workspaceId: string, exerciseId: string): OverridePicture[] | null {
  if (!Array.isArray(input) || input.length > MAX_OVERRIDE_PICTURES) return null;
  const out: OverridePicture[] = [];
  for (const item of input as unknown[]) {
    if (typeof item !== 'object' || item === null) return null;
    const { path, thumbPath } = item as { path?: unknown; thumbPath?: unknown };
    if (typeof path !== 'string' || typeof thumbPath !== 'string') return null;
    if (!isOverridePhotoPath(path, workspaceId, exerciseId) || thumbPath !== overrideThumbPath(path)) return null;
    if (out.some((p) => p.path === path)) return null;
    out.push({ path, thumbPath });
  }
  return out;
}

/** Every file of `before` that `after` no longer uses (to delete after saving). */
export function overrideFilesToRemove(before: readonly OverridePicture[], after: readonly OverridePicture[]): string[] {
  const kept = new Set(after.flatMap((p) => [p.path, p.thumbPath]));
  return before.flatMap((p) => [p.path, p.thumbPath]).filter((f) => !kept.has(f));
}
