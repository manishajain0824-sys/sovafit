import * as Updates from 'expo-updates';
import { DevSettings } from 'react-native';

/**
 * Restarts the app's code at once (Android's theme change: theme/android-theme.ts). Updates.reloadAsync() in a release
 * build; it throws in a development build, where DevSettings.reload() does the same.
 */
export async function reloadApp(): Promise<void> {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    DevSettings.reload();
    return;
  }
  try {
    await Updates.reloadAsync();
  } catch {
    // Not reloaded: the new theme applies at the next start.
  }
}
