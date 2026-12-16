import * as Updates from 'expo-updates';
import { DevSettings } from 'react-native';

/**
 * Restarts the app's code at once (Android's theme change: theme/android-theme.ts). Updates.reloadAsync() in a release
 * build; it throws in a development build, where DevSettings.reload() does the same. False when it could not restart
 * (a build without updates): the caller then undoes anything it set up for after the restart.
 */
export async function reloadApp(): Promise<boolean> {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    DevSettings.reload();
    return true;
  }
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    return false;
  }
}

/**
 * Restarts onto Settings (the Appearance change): marks Settings to be reopened, restarts, and clears the mark if the
 * restart didn't happen, so a later start doesn't open Settings out of the blue.
 */
export async function reloadOntoSettings(
  { mark, clear }: { mark: () => void; clear: () => void },
  reload: () => Promise<boolean> = reloadApp,
): Promise<boolean> {
  mark();
  const ok = await reload();
  if (!ok) clear();
  return ok;
}
