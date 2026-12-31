// The note under Settings > Notifications about hiding message text on the lock screen, and where its button goes.
// iOS: the per-app Show Previews setting. Android: the phone-wide lock screen setting (send-push marks coach messages
// PRIVATE in fcm.ts, so the phone hides their text when that setting is off; Android shows its own generic text).
import { Linking, Platform } from 'react-native';

export const PREVIEW_HINT =
  Platform.OS === 'ios'
    ? 'To hide message text on the lock screen, set Show Previews to When Unlocked in iOS Settings > Notifications > Sovafit.'
    : "To hide message text on the lock screen, turn off sensitive notifications on the lock screen in your phone's Settings.";

export async function openPreviewSettings(): Promise<void> {
  if (Platform.OS !== 'android') return Linking.openSettings();
  try {
    await Linking.sendIntent('android.settings.NOTIFICATION_SETTINGS');
  } catch {
    await Linking.openSettings();
  }
}
