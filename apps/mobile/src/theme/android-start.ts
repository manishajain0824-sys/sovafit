import * as SecureStore from 'expo-secure-store';
import { Appearance, Platform } from 'react-native';
import type { Appearance as Choice } from '@caltracker/design-tokens';
import { startThemeFor, type StartTheme } from './android-theme';
import { DARK_THEME_EVERYONE } from './dark-theme-everyone';

// Android only: what the app's code started in (android-theme.ts says why it is chosen once). Read synchronously while
// the modules load, before any StyleSheet colour is made, so this phone's choices live in SecureStore (it has a
// synchronous read; AsyncStorage doesn't). Nothing secret is stored. iOS never reads or writes these.

const CHOICE_KEY = 'caltracker.android.appearance';
const DARK_REFRESH_KEY = 'caltracker.android.darkRefresh';
const REOPEN_SETTINGS_KEY = 'caltracker.android.reopenSettings';

const android = Platform.OS === 'android';

function read(key: string): string | null {
  try {
    return SecureStore.getItem(key);
  } catch {
    return null;
  }
}

/** Saves a value; false when it could not be saved (the caller then doesn't restart: it would come back unchanged). */
function write(key: string, value: string): boolean {
  try {
    SecureStore.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** The theme this run of the app's code draws (Android). On iOS a placeholder that nothing reads. */
export const START: StartTheme = android
  ? startThemeFor({
      storedChoice: read(CHOICE_KEY),
      // After a restart the app's own Light/Dark override is still in force natively, so with Light or Dark chosen
      // this is that choice; with Match my phone the override was cleared first, so it is the phone's.
      phone: Appearance.getColorScheme(),
      storedDarkRefresh: read(DARK_REFRESH_KEY),
      darkEveryone: DARK_THEME_EVERYONE,
    })
  : { choice: 'system', scheme: 'light', darkRefresh: false };

/** Remembers the Appearance choice for the next start. */
export function saveStartChoice(choice: Choice): boolean {
  return write(CHOICE_KEY, choice);
}

let savedDarkRefresh = START.darkRefresh;
/** The dark refresh's last saved answer (dark-theme-flag.ts). */
export function savedDarkRefreshAnswer(): boolean {
  return savedDarkRefresh;
}
/** Remembers the dark refresh's gate answer for the next start. */
export function saveDarkRefreshAnswer(on: boolean): void {
  if (write(DARK_REFRESH_KEY, on ? '1' : '0')) savedDarkRefresh = on;
}

/** Asks the next start to open Settings again (the Appearance change restarted the app from there). */
export function markReopenSettings(): void {
  write(REOPEN_SETTINGS_KEY, '1');
}

/** Undoes markReopenSettings when the restart didn't happen (so a later start doesn't open Settings). */
export function clearReopenSettings(): void {
  write(REOPEN_SETTINGS_KEY, '0');
}

/** Read once at start: whether to reopen Settings. Cleared so it happens once. */
let reopenSettings = android && read(REOPEN_SETTINGS_KEY) === '1';
if (reopenSettings) write(REOPEN_SETTINGS_KEY, '0');

/** True once, right after an Appearance change restarted the app; Today then opens Settings again. */
export function takeReopenSettings(): boolean {
  const r = reopenSettings;
  reopenSettings = false;
  return r;
}
