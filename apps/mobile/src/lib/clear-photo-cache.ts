import { Image } from 'expo-image';

/**
 * Progress photos are shown with expo-image (cachePolicy "none" for the signed links). As a second layer, the image
 * caches are emptied after a delete / Turn off so no thumbnail outlives its file. A failure here never blocks the delete.
 */
export async function clearPhotoCachesChecked(): Promise<boolean> {
  try {
    const [disk, memory] = await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]);
    return disk !== false && memory !== false;
  } catch {
    return false; // best effort only
  }
}

/** The same clear for callers that don't need the answer (Sign out, deletes). Never throws. */
export async function clearPhotoCaches(): Promise<void> {
  await clearPhotoCachesChecked();
}
