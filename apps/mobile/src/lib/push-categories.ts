// iOS notification category for coach messages. send-push sets aps.category = 'message' on them (apns.ts). The lock
// screen shows the message text unless the person set Show Previews to When Unlocked / Never in iOS Settings; then iOS
// swaps the body for this placeholder (previewPlaceholder = UNNotificationCategory hiddenPreviewsBodyPlaceholder).
// No-op on Android.
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const MESSAGE_CATEGORY = 'message';
export const MESSAGE_PREVIEW_PLACEHOLDER = 'Your coach sent you a message.';

let made: Promise<void> | null = null;

/** Registers the category once per app session. Never throws. */
export function ensurePushCategories(): Promise<void> {
  if (Platform.OS !== 'ios') return Promise.resolve();
  made ??= Notifications.setNotificationCategoryAsync(MESSAGE_CATEGORY, [], { previewPlaceholder: MESSAGE_PREVIEW_PLACEHOLDER })
    .then(() => undefined)
    .catch((e: unknown) => {
      made = null; // try again next time
      console.warn(`[push] categories: ${e instanceof Error ? e.message : String(e)}`);
    });
  return made;
}
