// Create a food, "Scan the label": takes or chooses a photo of the nutrition panel and reads its text on the phone
// (Apple Vision on iOS, ML Kit on Android, through expo-text-extractor). Free, no network: the photo is never uploaded,
// and the copies made here are deleted after reading. The text becomes numbers in packages/shared (parseNutritionLabel).
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { SaveFormat } from 'expo-image-manipulator';
import { extractTextFromImage, isSupported } from 'expo-text-extractor';
import { FULL_MAX_EDGE, fitWithin, parseNutritionLabel, type LabelScan } from '@caltracker/shared';
import { PhotoError, render } from './compress-photo';

export type LabelSource = 'camera' | 'library';

const drop = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    // Already gone, or the picker's own copy: the app cache is cleared anyway.
  }
};

/** Only a file:// copy inside the app cache: a content:// or any other path could be the person's own photo. */
export const isCacheCopy = (uri: string, cacheUri: string): boolean => {
  const root = cacheUri.endsWith('/') ? cacheUri : `${cacheUri}/`;
  return uri.startsWith('file://') && uri.startsWith(root) && !/(^|\/)\.\.(\/|$)/.test(uri.slice(root.length));
};

/** The scan of the label photo, or null when the person cancels. Throws PhotoError with copy to show. */
export async function scanLabel(source: LabelSource): Promise<LabelScan | null> {
  if (!isSupported) throw new PhotoError("This phone can't read labels. Type the numbers instead.");
  let res: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new PhotoError('Allow camera access for Sovafit in Settings to scan a label.');
    res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  } else {
    res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  }
  const asset = res.canceled ? undefined : res.assets[0];
  if (!asset) return null;
  // An upright, smaller copy: text recognition ignores the photo's rotation tag, and a smaller image reads faster.
  let upright: string | null = null;
  try {
    upright = (await render(asset.uri, fitWithin(asset.width, asset.height, FULL_MAX_EDGE), SaveFormat.JPEG, 0.9)).uri;
    return parseNutritionLabel(await extractTextFromImage(upright));
  } catch {
    throw new PhotoError("Couldn't read that photo. Please try again.");
  } finally {
    if (upright) drop(upright);
    // The picker's own copy in the app cache goes too; anything else is left alone.
    if (isCacheCopy(asset.uri, Paths.cache.uri)) drop(asset.uri);
  }
}
