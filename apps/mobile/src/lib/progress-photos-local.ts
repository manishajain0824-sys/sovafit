// Local copies of a progress photo being added: the picked original and the shrunk photo and thumbnail sit in the app
// cache. They are removed once the add has finished (saved or not), so no photo lingers on the phone. Only the exact
// files of THIS photo are removed, and only when they are inside the cache folder: never a whole folder, because other
// features (unsent drafts, meal photos, queued message photos) keep their files in the same cache folders.
// Never throws: clearing is best effort and never blocks the action.
import { File, Paths } from 'expo-file-system';

/** Removes these files (file:// URIs), skipping anything outside the app cache. Never throws. */
export function clearPhotoFiles(uris: ReadonlyArray<string | null | undefined>): void {
  const cache = Paths.cache.uri;
  for (const uri of uris) {
    if (!uri || !uri.startsWith(cache)) continue;
    try {
      const f = new File(uri);
      if (f.exists) f.delete();
    } catch {
      // already gone or locked: keep going
    }
  }
}
