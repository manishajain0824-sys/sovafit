import { Image } from 'expo-image';

/**
 * Progress photos are shown with expo-image (cachePolicy "none" for the signed links). As a second layer, the image
 * caches are emptied after a delete / Turn off so no thumbnail outlives its file. A failure here never blocks the delete.
 */
export async function clearPhotoCaches(): Promise<void> {
  try {
    await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]);
  } catch {
    // best effort only
  }
}
