// The switch for "Photograph the label" (label photo screens, drawing-v2): the button on the scanner's Not found
// card, and the label camera behind it (food/label).
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team), on an iPhone or iPad whose build has
// the label reader: the same check, list and phone cache as the refreshed Dark (useInternalAccount in
// logger-v2-flag.ts: public.analytics_internal(), which compares SHA-256 hashes of the signed-in email; no address is
// ever in the app). While that answer is not known yet the account counts as not internal. Every other client keeps the
// scanner as it was: Not found offers Create a food as its main button, and the label camera sends them back to the
// scanner. Create a food and Edit food are the same for everyone (a form is only filled from a photo by the camera).
// Android stays hidden: it has no reader, and it is also said here on its own, so a reader added there later does not
// switch this on by itself.
// - LABEL_PHOTO_EVERYONE = true gives it to every client with the reader: a one-line over-the-air update, no build.
import { Platform } from 'react-native';
import { labelReader } from './label-reader-native';
import { useInternalAccount } from './logger-v2-flag';

/** Every client with the label reader gets "Photograph the label" (not only internal accounts). Off for now. */
export const LABEL_PHOTO_EVERYONE = false;

/** Whether "Photograph the label" is offered: iPhone or iPad, a build with the reader, and rolled out or internal. */
export function labelPhotoOn({ everyone, internal, ios, reader }: { everyone: boolean; internal: boolean; ios: boolean; reader: boolean }): boolean {
  return reader && ios && (everyone || internal);
}

/** Whether the label photo is on for the signed-in user now (false while their internal answer is unknown). */
export function useLabelPhoto(): boolean {
  return labelPhotoOn({ everyone: LABEL_PHOTO_EVERYONE, internal: useInternalAccount(), ios: Platform.OS === 'ios', reader: labelReader.available });
}
