// The client's own profile photo (AV1): one small store the Profile screen and the Today header both read, plus taking
// or choosing a photo (square crop), shrinking it on the phone, uploading it and removing it. Same files and column
// as the coach's photo: avatars/{user id}/avatar.{ext} + avatar-thumb.{ext}, and profiles.avatar_path.
import { useEffect, useSyncExternalStore } from 'react';
import { SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { encode, render } from './compress-photo';
import { optimistically, profilePhotoPaths, profilePhotoSizes, staleProfilePhotoPaths, allProfilePhotoPaths } from './profile-photo-logic';
import { reportError } from './error-reporting';
import { isNetworkFailure } from './network-failure';
import { supabase } from './supabase';

const BUCKET = 'avatars';
const CONTENT_TYPE = { webp: 'image/webp', jpg: 'image/jpeg' } as const;

/**
 * `path`: the saved photo (profiles.avatar_path) or null. `version`: profiles.updated_at, so a replaced photo never
 * comes from the image cache. `localUri`: the photo just picked, shown at once while (and after) it uploads.
 */
export type MyPhoto = { userId: string | null; path: string | null; version: string | null; localUri: string | null; loaded: boolean };

const EMPTY: MyPhoto = { userId: null, path: null, version: null, localUri: null, loaded: false };
let state: MyPhoto = EMPTY;
const listeners = new Set<() => void>();

function set(next: MyPhoto) {
  state = next;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export class ProfilePhotoError extends Error {}

async function fetchMine(userId: string): Promise<void> {
  const { data, error } = await supabase.from('profiles').select('avatar_path, updated_at').eq('id', userId).maybeSingle();
  if (error || state.userId !== userId) return; // offline: initials until next time
  // Never undo a change made on this phone while the read was on its way.
  if (state.loaded) return;
  set({ ...state, path: data?.avatar_path ?? null, version: data?.updated_at ?? null, loaded: true });
}

/** My photo, loaded once per signed-in user. */
export function useMyPhoto(userId: string | null): MyPhoto {
  const snap = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (!userId) return;
    if (state.userId !== userId) set({ ...EMPTY, userId });
    if (!state.loaded) void fetchMine(userId);
  }, [userId]);
  return snap.userId === userId ? snap : { ...EMPTY, userId };
}

/** Opens the camera or the photo library with the iOS square crop. Null when cancelled. */
async function pick(source: 'take' | 'choose'): Promise<{ uri: string; width: number; height: number } | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1, exif: false };
  if (source === 'take') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new ProfilePhotoError('camera_denied');
  }
  const result = source === 'take' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, width: asset.width, height: asset.height } : null;
}

/** 512 px plus a 256 px thumbnail, WebP (JPEG if the phone can't write WebP), shared with the other photo code. */
async function shrink(source: { uri: string; width: number; height: number }) {
  try {
    const sizes = profilePhotoSizes(source.width, source.height);
    const full = await encode(source.uri, sizes.full, 0.82);
    const thumb = await render(source.uri, sizes.thumb, full.ext === 'webp' ? SaveFormat.WEBP : SaveFormat.JPEG, 0.7);
    return { fullUri: full.uri, thumbUri: thumb.uri, ext: full.ext };
  } catch (e) {
    reportError('photo', e, { step: 'prepare' });
    throw new ProfilePhotoError('Couldn’t prepare that photo. Please try another.');
  }
}

async function upload(path: string, uri: string, contentType: string) {
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType, upsert: true, cacheControl: '3600' });
  if (error) {
    if (!isNetworkFailure(error)) reportError('photo', error, { step: 'upload' });
    throw new ProfilePhotoError('Couldn’t upload your photo. Please try again.');
  }
}

/**
 * Take or choose, crop square, shrink, upload, then point the profile at it. The new photo shows at once; on a
 * failure the old one comes back and the error is thrown. Returns false when the picker was cancelled.
 */
export async function setProfilePhoto(userId: string, source: 'take' | 'choose'): Promise<boolean> {
  const picked = await pick(source);
  if (!picked) return false;
  const photo = await shrink(picked);
  const prev = { ...state };
  const paths = profilePhotoPaths(userId, photo.ext);
  await optimistically(set, prev, { ...prev, userId, localUri: photo.thumbUri }, async () => {
    await upload(paths.full, photo.fullUri, CONTENT_TYPE[photo.ext]);
    await upload(paths.thumb, photo.thumbUri, CONTENT_TYPE[photo.ext]);
    const { data, error } = await supabase.from('profiles').update({ avatar_path: paths.full }).eq('id', userId).select('updated_at').maybeSingle();
    if (error) throw new ProfilePhotoError('Couldn’t save your photo. Please try again.');
    // Best effort: the other format's files, if the photo used to be saved the other way.
    void supabase.storage.from(BUCKET).remove(staleProfilePhotoPaths(userId, photo.ext));
    return { ...state, userId, path: paths.full, version: data?.updated_at ?? new Date().toISOString(), localUri: photo.thumbUri, loaded: true };
  });
  return true;
}

/** Back to initials. The profile is cleared first so a failed file delete can't leave a broken photo link. */
export async function removeProfilePhoto(userId: string): Promise<void> {
  const prev = { ...state };
  await optimistically(set, prev, { ...prev, path: null, localUri: null }, async () => {
    const { error } = await supabase.from('profiles').update({ avatar_path: null }).eq('id', userId);
    if (error) throw new ProfilePhotoError('Couldn’t remove your photo. Please try again.');
    // Best effort: the files are private and nothing points at them any more.
    void supabase.storage.from(BUCKET).remove(allProfilePhotoPaths(userId));
    return { ...state, path: null, localUri: null, loaded: true };
  });
}
