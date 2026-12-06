// Hands a picked meal photo from Add food to the meal editor. Route params are reachable by any caltracker:// link,
// so they carry only an opaque id: the photo itself (its local file URIs) stays in memory for this app run, and is
// used only when both files are the shrunk copies the app wrote to its own cache (ImageManipulator output). A link can
// therefore never attach another app file, or a remote URL, as a meal photo. Pure, so it is unit tested.
import type { PickedMealPhoto } from './pick-meal-photo';

/** The cache sub-folder expo-image-manipulator saves to (compress-photo.ts). */
const MANIPULATOR_DIR = 'ImageManipulator/';

/** iOS reports the container under /var or its real path /private/var depending on the API: treat them as one. */
const canonical = (uri: string) => uri.replace(/^file:\/\/\/private\/var\//, 'file:///var/');

/** True for a file the app wrote under `<cache>/ImageManipulator/`, with no `..` tricks. */
export function isAppCacheFile(rawUri: string, rawCacheDirUri: string): boolean {
  const uri = canonical(rawUri);
  const cacheDirUri = canonical(rawCacheDirUri);
  if (!cacheDirUri.startsWith('file://')) return false;
  const base = (cacheDirUri.endsWith('/') ? cacheDirUri : `${cacheDirUri}/`) + MANIPULATOR_DIR;
  if (!uri.startsWith(base)) return false;
  let rest: string;
  try {
    rest = decodeURIComponent(uri.slice(base.length));
  } catch {
    return false;
  }
  return rest.length > 0 && !rest.split('/').some((part) => part === '..' || part === '.' || part === '');
}

type Params = Record<string, string | string[] | undefined>;

export function createMealPhotoHandoff(cacheDirUri: () => string) {
  const picked = new Map<string, PickedMealPhoto>();
  return {
    /** Remembers the photo and returns the route params for it: its id only. */
    toParams(p: PickedMealPhoto): Record<string, string> {
      picked.set(p.local.id, p);
      return { photoId: p.local.id };
    },
    /** The photo this app run picked under that id, or null (unknown id, or files outside the app cache). */
    fromParams(q: Params): PickedMealPhoto | null {
      const id = q.photoId;
      if (typeof id !== 'string') return null;
      const p = picked.get(id);
      if (!p) return null;
      const cache = cacheDirUri();
      return isAppCacheFile(p.local.fullUri, cache) && isAppCacheFile(p.local.thumbUri, cache) ? p : null;
    },
  };
}
