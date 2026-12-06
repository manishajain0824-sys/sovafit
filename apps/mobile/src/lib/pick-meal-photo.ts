// Takes or chooses a meal photo and shrinks it on the phone (1600 px long edge plus a 320 px thumbnail), ready for
// the meal editor. Null when the person cancels.
import { Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { FULL_MAX_EDGE, fitWithin } from '@caltracker/shared';
import { PhotoError, compressPhoto } from './compress-photo';
import type { LocalMealPhoto } from './food-queue';
import { createMealPhotoHandoff } from './meal-photo-handoff';

export type PickedMealPhoto = { local: LocalMealPhoto; width: number; height: number };

export async function pickMealPhoto(source: 'camera' | 'library'): Promise<PickedMealPhoto | null> {
  let res: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new PhotoError('Allow camera access for Sovafit in Settings to take a photo.');
    res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  } else {
    res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  }
  const asset = res.canceled ? undefined : res.assets[0];
  if (!asset) return null;
  const local = await compressPhoto({ uri: asset.uri, width: asset.width, height: asset.height });
  const size = fitWithin(asset.width, asset.height, FULL_MAX_EDGE);
  return { local, width: size.width, height: size.height };
}

// Route params carry only the photo's id; the photo stays in memory and must be the app's own cache copy
// (meal-photo-handoff.ts), so a caltracker:// link can never attach an arbitrary file or URL as a meal photo.
const handoff = createMealPhotoHandoff(() => Paths.cache.uri);

/** The picked photo as route params for the meal editor (and back): its id only. */
export const photoParams = (p: PickedMealPhoto): Record<string, string> => handoff.toParams(p);

/** The photo those params stand for, or null when this app run did not pick it. */
export const photoFromParams = (q: Record<string, string | string[] | undefined>): PickedMealPhoto | null => handoff.fromParams(q);
