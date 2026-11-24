// The client's own profile photo (AV1 board, approved 2026-11-23): what the action sheet offers, where the files live
// and how big they are. Pure, so it is unit tested; the picking, shrinking and uploading is profile-photo.ts.
import { fitWithin, type PhotoExt } from '@caltracker/shared';
import { accountInitials } from './settings-logic';

/** The cropped square is shrunk to this on the phone before upload (a profile photo never needs more). */
export const PROFILE_PHOTO_EDGE = 512;
/** The small copy every list, post and chat shows (a 76 pt circle at 3x is 228 px). */
export const PROFILE_THUMB_EDGE = 256;

export type ProfilePhotoAction = 'take' | 'choose' | 'remove' | 'cancel';
export type ProfilePhotoOption = { key: ProfilePhotoAction; label: string; style?: 'destructive' | 'cancel' };

/** Take photo, Choose photo, Remove photo (red; only when a photo is set) and Cancel. */
export function profilePhotoOptions(hasPhoto: boolean): ProfilePhotoOption[] {
  return [
    { key: 'take', label: 'Take photo' },
    { key: 'choose', label: 'Choose photo' },
    ...(hasPhoto ? [{ key: 'remove' as const, label: 'Remove photo', style: 'destructive' as const }] : []),
    { key: 'cancel', label: 'Cancel', style: 'cancel' },
  ];
}

/** The same options as the iOS action sheet takes them (labels plus the Cancel and red button indexes). */
export function profilePhotoSheet(hasPhoto: boolean) {
  const options = profilePhotoOptions(hasPhoto);
  const destructive = options.findIndex((o) => o.style === 'destructive');
  return {
    title: 'Profile photo',
    options: options.map((o) => o.label),
    keys: options.map((o) => o.key),
    cancelButtonIndex: options.findIndex((o) => o.style === 'cancel'),
    destructiveButtonIndex: destructive >= 0 ? destructive : undefined,
  };
}

function folder(userId: string): string {
  if (!userId) throw new Error('A profile photo needs the signed-in user.');
  return userId;
}

/** Same convention as the coach's photo: `{user id}/avatar.{ext}` and `{user id}/avatar-thumb.{ext}`. */
export function profilePhotoPaths(userId: string, ext: PhotoExt): { full: string; thumb: string } {
  const base = folder(userId);
  return { full: `${base}/avatar.${ext}`, thumb: `${base}/avatar-thumb.${ext}` };
}

/** The other format's files, left over when the photo used to be saved the other way (removed after a save). */
export function staleProfilePhotoPaths(userId: string, ext: PhotoExt): string[] {
  const other = profilePhotoPaths(userId, ext === 'webp' ? 'jpg' : 'webp');
  return [other.full, other.thumb];
}

/** Every file Remove photo deletes. */
export function allProfilePhotoPaths(userId: string): string[] {
  return (['webp', 'jpg'] as const).flatMap((ext) => {
    const p = profilePhotoPaths(userId, ext);
    return [p.full, p.thumb];
  });
}

/** The sizes the picked (already square-cropped) photo is shrunk to, never enlarging. */
export function profilePhotoSizes(width: number, height: number) {
  return { full: fitWithin(width, height, PROFILE_PHOTO_EDGE), thumb: fitWithin(width, height, PROFILE_THUMB_EDGE) };
}

/** The initials shown when there is no photo (same rule as the Today header). */
export const profilePhotoInitials = accountInitials;

/** VoiceOver: one button for the circle and the "+" badge. */
export function profilePhotoA11y(hasPhoto: boolean): { label: string; hint: string } {
  return { label: 'Profile photo', hint: hasPhoto ? 'Change or remove your profile photo' : 'Take or choose a profile photo' };
}

/**
 * Shows `next` straight away, runs the save and shows what it returns; if the save fails, `prev` comes back and the
 * error is rethrown (the screen says what went wrong).
 */
export async function optimistically<S>(show: (s: S) => void, prev: S, next: S, save: () => Promise<S>): Promise<S> {
  show(next);
  try {
    const saved = await save();
    show(saved);
    return saved;
  } catch (e) {
    show(prev);
    throw e;
  }
}
