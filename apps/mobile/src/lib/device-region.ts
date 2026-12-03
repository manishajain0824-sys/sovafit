// The phone's region (iOS Settings > General > Language & Region), used only to pick a distance unit for someone who
// never chose one (resolveDistanceUnit in @caltracker/shared: India -> km, US/UK -> mi). expo-localization has shipped
// in every build since PostHog analytics, so this is safe over the air.
import { getLocales } from 'expo-localization';

/** Two-letter region code ('IN', 'US'), or null when the phone doesn't say. */
export function deviceRegion(): string | null {
  try {
    return getLocales()[0]?.regionCode ?? null;
  } catch {
    return null;
  }
}
