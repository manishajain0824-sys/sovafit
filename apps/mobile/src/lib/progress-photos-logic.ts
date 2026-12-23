// Progress photos (PR2, the app): the pure parts, unit tested. The database side is
// supabase/migrations/20261214400000_progress_photos.sql: explicit opt-in (consent), one photo per angle per checkpoint
// day, a private bucket with 1 MB files, and functions that return the files the app must remove after a delete or an
// opt-out.
import { isPausedRefusal } from './access';
import { isNetworkFailure, isNoSignal } from './network-failure';

export const PROGRESS_PHOTO_BUCKET = 'progress-photos';
/** The bucket's limit for a photo (and the table's check). */
export const PROGRESS_PHOTO_MAX_BYTES = 1_048_576;
/** The table's limit for a thumbnail. */
export const PROGRESS_THUMB_MAX_BYTES = 153_600;
/** Signed links last this long: enough to look at the screen, never a lasting public link. */
export const PROGRESS_PHOTO_LINK_SECONDS = 600;
/** Files in the client's folder that no photo uses and that are older than this are left-overs (a failed remove or
 * an upload that never became a photo) and are removed when the screen opens. Long enough that an upload still on
 * its way to add_progress_photo is never touched. */
export const STRAY_FILE_AGE_MS = 30 * 60 * 1000;

/** First try, then lower and lower quality until the file fits. */
export const QUALITY_STEPS = [0.82, 0.65, 0.5, 0.35] as const;

export const ANGLES = ['front', 'side', 'back'] as const;
export type Angle = (typeof ANGLES)[number];
export const ANGLE_LABEL: Record<Angle, string> = { front: 'Front', side: 'Side', back: 'Back' };

export type ProgressPhoto = { id: string; angle: Angle; takenOn: string; takenAt: string; photoPath: string; thumbPath: string };
export type PhotoDay = { day: string; photos: Partial<Record<Angle, ProgressPhoto>> };

export class PhotoTooBigError extends Error {}

/**
 * Makes a copy at each quality in turn until one is at most `limit` bytes. Throws PhotoTooBigError when even the
 * lowest quality is too big.
 */
export async function underLimit<T extends { uri: string }>(
  make: (quality: number) => Promise<T>,
  sizeOf: (uri: string) => number | Promise<number>,
  limit: number,
  steps: readonly number[] = QUALITY_STEPS,
): Promise<T & { bytes: number }> {
  for (const q of steps) {
    const out = await make(q);
    const bytes = await sizeOf(out.uri);
    if (bytes > 0 && bytes <= limit) return { ...out, bytes };
  }
  throw new PhotoTooBigError('too_big');
}

/** {workspace}/{client}/{id}.{ext} and its -thumb (the database checks the same shape). */
export function photoPaths(workspaceId: string, userId: string, id: string, ext: 'webp' | 'jpg') {
  const base = `${workspaceId}/${userId}/${id}`;
  return { photo: `${base}.${ext}`, thumb: `${base}-thumb.${ext}` };
}

/** The client's own folder in the bucket. */
export const photoFolder = (workspaceId: string, userId: string) => `${workspaceId}/${userId}`;

/** Checkpoint days, newest first, each with its front / side / back. */
export function groupByDay(photos: readonly ProgressPhoto[]): PhotoDay[] {
  const byDay = new Map<string, PhotoDay>();
  for (const p of photos) {
    const d = byDay.get(p.takenOn) ?? { day: p.takenOn, photos: {} };
    d.photos[p.angle] = p;
    byDay.set(p.takenOn, d);
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

/** Today first (empty when nothing is taken yet, so its slots can be filled), then the older days. */
export function daysWithToday(photos: readonly ProgressPhoto[], today: string): PhotoDay[] {
  const days = groupByDay(photos);
  return days.some((d) => d.day === today) ? days : [{ day: today, photos: {} }, ...days];
}

/**
 * Files to remove: those in the folder that no photo uses and are old enough not to be an upload still on its way.
 * `files` are the names inside the folder, as Storage lists them.
 */
export function strayFiles(
  folder: string,
  files: readonly { name: string; created_at?: string | null }[],
  photos: readonly ProgressPhoto[],
  now: number,
): string[] {
  const used = new Set(photos.flatMap((p) => [p.photoPath, p.thumbPath]));
  return files
    .filter((f) => {
      const at = f.created_at ? Date.parse(f.created_at) : NaN;
      return Number.isFinite(at) && now - at > STRAY_FILE_AGE_MS;
    })
    .map((f) => `${folder}/${f.name}`)
    .filter((path) => /\.(webp|jpg)$/.test(path) && !used.has(path));
}

// ---- What the screen shows ----

export type PhotosState = { status: 'loading' | 'ready' | 'offline' | 'error'; consented: boolean | null };
export type PhotosMode = 'loading' | 'consent' | 'photos' | 'error';

/**
 * Consent gating: nothing can be taken or uploaded until the client has opted in on this phone's latest answer from
 * the server. Unknown (no answer yet) is never treated as opted in.
 */
export function photosMode(s: PhotosState): PhotosMode {
  if (s.consented === true) return 'photos';
  if (s.consented === false) return 'consent';
  if (s.status === 'loading') return 'loading';
  return 'error';
}

export const canAddPhotos = (s: PhotosState): boolean => photosMode(s) === 'photos';

/**
 * Opting out must always be reachable, also when the app can't tell whether the client opted in: a paused client reads
 * nothing (so looks opted out) but may still turn photos off and delete them, and a failed read must not hide it.
 * Turning off with nothing saved is harmless (the database returns no files). Only while the first read is on its way
 * is it hidden.
 */
export const canTurnOff = (s: PhotosState): boolean => photosMode(s) !== 'loading';

/** What to say after a delete or opt-out: plain when the files are gone, else that they'll be removed later. */
export function afterRemoveMessage(what: 'photo' | 'all', filesRemoved: boolean): string | null {
  if (filesRemoved) return what === 'all' ? 'Progress photos are off. Nothing is shared with your coach now.' : null;
  return what === 'photo'
    ? 'Photo deleted. Its files couldn’t be removed from storage yet (no signal?). They’ll be removed next time you open Progress photos.'
    : 'Progress photos are off. Some files couldn’t be removed from storage yet (no signal?). They’ll be removed next time you open Progress photos.';
}

// ---- Errors: plain words for every refusal the database can give ----

export type PhotoErrorCode =
  | 'offline'
  | 'paused'
  | 'too_many_files'
  | 'photo_cap'
  | 'angle_taken'
  | 'no_consent'
  | 'too_big'
  | 'not_found'
  | 'failed';

export const PHOTO_ERROR_COPY: Record<PhotoErrorCode, string> = {
  offline: 'You’re offline. Nothing was saved. Try again when you have signal.',
  paused: 'Your coach has paused your account, so you can’t add photos right now.',
  too_many_files: 'You’ve reached the limit for photo files. Delete some old photos, or try again in an hour.',
  photo_cap: 'You can keep 24 check-ins. Delete an old one first.',
  angle_taken: 'There’s already a photo for that angle today. Delete it first.',
  no_consent: 'Turn on progress photos first.',
  too_big: 'That photo is too big. Please try another.',
  not_found: 'That photo was already deleted.',
  failed: 'Something went wrong. Please try again.',
};

const HINTS: Partial<Record<string, PhotoErrorCode>> = {
  too_many_files: 'too_many_files',
  photo_cap: 'photo_cap',
  angle_taken: 'angle_taken',
  no_consent: 'no_consent',
  too_big: 'too_big',
};

/** A failed photo call goes to error reporting only when it is a real fault: a timeout or a held read is the connection, not a bug. */
export const shouldReportPhotoError = (code: PhotoErrorCode, e: unknown): boolean => code === 'failed' && !isNetworkFailure(e);

/**
 * Which refusal this is. Handles PostgREST errors (code, message, hint) and Storage errors, which carry only the
 * database's message text (and an HTTP status for a file over the bucket's size limit).
 */
export function photoErrorCode(e: unknown): PhotoErrorCode {
  if (e instanceof PhotoTooBigError) return 'too_big';
  if (isNoSignal(e)) return 'offline';
  if (isNetworkFailure(e)) return 'failed'; // a timeout: not sure nothing was saved
  if (isPausedRefusal(e)) return 'paused';
  if (typeof e !== 'object' || e === null) return 'failed';
  const { hint, message, statusCode, status } = e as { hint?: unknown; message?: unknown; statusCode?: unknown; status?: unknown };
  const fromHint = typeof hint === 'string' ? HINTS[hint] : undefined;
  if (fromHint) return fromHint;
  const text = typeof message === 'string' ? message : '';
  if (/too_many_files|too many photo files/i.test(text)) return 'too_many_files';
  if (/photo_cap|keep 24 check-ins/i.test(text)) return 'photo_cap';
  if (statusCode === '413' || status === 413 || /maximum allowed size|payload too large|too big/i.test(text)) return 'too_big';
  if (/photo not found/i.test(text)) return 'not_found';
  return 'failed';
}

export class ProgressPhotoError extends Error {
  constructor(
    readonly code: PhotoErrorCode,
    message = PHOTO_ERROR_COPY[code],
  ) {
    super(message);
  }
}

/** The error to throw for the screen: the friendly words, the code kept for tests and the paused screen. */
export const toPhotoError = (e: unknown): ProgressPhotoError => (e instanceof ProgressPhotoError ? e : new ProgressPhotoError(photoErrorCode(e)));

// ---- Consent wording (DRAFT: the product owner approves it before release) ----

export const CONSENT_COPY = {
  title: 'Progress photos',
  lines: [
    'Take front, side and back photos to see how your body changes over time.',
    'Only you and your coach can see them. They are never shared in the community or with anyone else.',
    'You can delete any photo, or turn progress photos off and delete them all, at any time.',
  ],
  agree: 'Turn on progress photos',
  notNow: 'Not now',
} as const;
