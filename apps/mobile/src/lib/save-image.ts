// "Save image": renders a share card view to a picture in the photo library. The permission is asked once, the first time.
//
// expo-media-library 58 replaced its functions with classes: the old `saveToLibraryAsync` exported from the package
// root now throws on every call (it only survives under "expo-media-library/legacy"). Saving goes through
// `Asset.create`, which needs only add-only access.
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import type { RefObject } from 'react';
import { PixelRatio, Platform, type HostInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { captureOptions, saveCard, saveDeniedTitle, saveMessages, type SaveImageResult, type SavedSize } from './save-image-logic';

export type { SaveImageResult } from './save-image-logic';

/** This phone's wording ("Saved to Photos" on iOS, "Saved to Gallery" on Android). */
export const SAVE_MESSAGES = saveMessages(Platform.OS);
export const SAVE_DENIED_TITLE = saveDeniedTitle(Platform.OS);

export function saveCardToPhotos(card: RefObject<HostInstance | null>, size: SavedSize = 'card'): Promise<SaveImageResult> {
  return saveCard({
    // Write-only: the app adds pictures and never reads the library.
    requestAddPermission: async () => (await requestPermissionsAsync(true)).granted,
    capture: async (fallback) => {
      if (!card.current) throw new Error('The share card is not on screen yet.');
      // ShareCard is drawn 1,080 px wide on this phone; the size (points on iOS, pixels on Android) pins the file to
      // exactly 1080 × 1350 px, and equals the view's own size, so the fallback renderer fills the whole picture too.
      // The summary picture ('own') is left at its own size, which both renderers fill.
      return captureRef(card, captureOptions(size, fallback, Platform.OS, PixelRatio.get()));
    },
    addToLibrary: async (uri) => {
      await Asset.create(uri);
    },
    report: (step, error) => {
      if (__DEV__) console.warn(`Save image failed at ${step}`, error);
    },
  });
}
