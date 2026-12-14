// Local copies of progress photos. Picking and shrinking a photo leaves files in the app cache (the picker's originals,
// the shrunk copies and thumbnails), and showing one leaves the downloaded image in the URL cache. They are cleared
// after an upload, a delete and Turn off, so no photo outlives its deletion on the phone. Only these three folders are
// touched; every other cache and file is left alone. Never throws: clearing is best effort and never blocks the action.
import { Directory, Paths } from 'expo-file-system';

/** Cache folders written by the image picker and the image manipulator (expo modules). */
const PHOTO_CACHE_FOLDERS = ['ImagePicker', 'ImageManipulator'] as const;
/** Where iOS keeps downloaded response bodies, inside the app's own folder in the cache (shown photos land here). */
const URL_CACHE_FOLDER = 'fsCachedData';

function emptyFolder(dir: Directory): void {
  if (!dir.exists) return;
  for (const entry of dir.list()) {
    try {
      entry.delete();
    } catch {
      // one stubborn file does not stop the rest
    }
  }
}

/** Removes the picked originals, shrunk copies and thumbnails, and downloaded photos. Never throws. */
export function clearProgressPhotoCopies(): void {
  try {
    for (const name of PHOTO_CACHE_FOLDERS) {
      try {
        emptyFolder(new Directory(Paths.cache, name));
      } catch {
        // keep going
      }
    }
    for (const entry of Paths.cache.list()) {
      if (!(entry instanceof Directory)) continue;
      try {
        emptyFolder(new Directory(entry, URL_CACHE_FOLDER));
      } catch {
        // keep going
      }
    }
  } catch {
    // best effort
  }
}
