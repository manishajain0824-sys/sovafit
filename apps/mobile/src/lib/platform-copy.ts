import { Platform } from 'react-native';

// Words that name the phone's own apps. iOS keeps its exact wording; Android gets the neutral name (the Android
// emulator check, 1 Dec 2026: "iPhone Settings" showed on a Pixel).

/** Where Linking.openSettings() lands: "iPhone Settings" on iOS, "Settings" on Android. */
export const SETTINGS_APP = Platform.OS === 'ios' ? 'iPhone Settings' : 'Settings';

/** Where the app is updated from: "the App Store" on iOS, "Google Play" on Android. */
export const APP_STORE = Platform.OS === 'ios' ? 'the App Store' : 'Google Play';

/** This device in a sentence: "iPhone" on iOS, "phone" on Android ("paused while phone notifications are off"). */
export const DEVICE = Platform.OS === 'ios' ? 'iPhone' : 'phone';

/** The phone's health app: "Apple Health" on iOS, "Health Connect" on Android (lib/health-source.ts reads it). */
export const HEALTH_APP = Platform.OS === 'ios' ? 'Apple Health' : 'Health Connect';
