// The switch for "Photograph the label" (label photo screens, drawing-v2): the button on the scanner's Not found
// card and on Create a food, and the label camera behind them (food/label).
//
// Who sees it: everyone on an iPhone or iPad whose build has the label reader (MJ, 30 Dec 2026). Android stays typing
// only: it has no reader, and it is also said here on its own, so a reader added there later does not switch this on by
// itself.
// - LABEL_PHOTO_EVERYONE = false takes it back to internal accounts only (useInternalAccount in logger-v2-flag.ts:
//   public.analytics_internal(), hashed emails; unknown counts as not internal): a one-line over-the-air update.
import { Platform } from 'react-native';
import { labelReader } from './label-reader-native';
import { useInternalAccount } from './logger-v2-flag';

/** Every client with the label reader gets "Photograph the label" (not only internal accounts). */
export const LABEL_PHOTO_EVERYONE = true;

/** Whether "Photograph the label" is offered: iPhone or iPad, a build with the reader, and rolled out or internal. */
export function labelPhotoOn({ everyone, internal, ios, reader }: { everyone: boolean; internal: boolean; ios: boolean; reader: boolean }): boolean {
  return reader && ios && (everyone || internal);
}

/** Whether the label photo is on for the signed-in user now (false while their internal answer is unknown). */
export function useLabelPhoto(): boolean {
  return labelPhotoOn({ everyone: LABEL_PHOTO_EVERYONE, internal: useInternalAccount(), ios: Platform.OS === 'ios', reader: labelReader.available });
}
