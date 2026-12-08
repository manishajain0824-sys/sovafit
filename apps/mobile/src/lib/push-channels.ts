// Android notification channels (Android plan, task B4). Android 13+ shows the notification permission prompt only
// once the app has a channel, and every notification needs one, so they are made at start-up, before any prompt.
// One per group in Settings › Notifications (send-push names it in each FCM message, packages/shared pushChannelFor),
// plus 'default' for the test push and on-device reminders. Ids are fixed forever: Android keeps each person's
// per-channel settings under the id. No-op on iOS.
import { DEFAULT_PUSH_CHANNEL, PUSH_CHANNELS } from '@caltracker/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/** The channels this app makes on Android: [id, name], 'default' first. */
export const ANDROID_CHANNELS: ReadonlyArray<{ id: string; name: string }> = [DEFAULT_PUSH_CHANNEL, ...PUSH_CHANNELS];

let made: Promise<void> | null = null;

/** Creates (or updates the names of) the channels once per app session. Never throws. */
export function ensurePushChannels(): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  made ??= Promise.all(
    ANDROID_CHANNELS.map((c) =>
      Notifications.setNotificationChannelAsync(c.id, {
        name: c.name,
        importance: c.id === DEFAULT_PUSH_CHANNEL.id ? Notifications.AndroidImportance.DEFAULT : Notifications.AndroidImportance.HIGH,
        sound: 'default',
      }),
    ),
  )
    .then(() => undefined)
    .catch((e: unknown) => {
      made = null; // try again next time
      console.warn(`[push] channels: ${e instanceof Error ? e.message : String(e)}`);
    });
  return made;
}
