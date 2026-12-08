import { DEFAULT_APPEARANCE, parseAppearance, type Appearance } from '@caltracker/design-tokens';

/** AsyncStorage key for the Appearance setting (per device, like the boards say: "Stored on the phone"). */
export const APPEARANCE_KEY = 'caltracker.appearance';

export type AppearanceStore = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };

/** What the native Appearance override should be: 'auto' follows the phone. */
export function overrideFor(appearance: Appearance): 'light' | 'dark' | 'auto' {
  return appearance === 'system' ? 'auto' : appearance;
}

/** The stored choice, or Match my phone. Never throws: a storage error means the default. */
export async function readAppearance(store: AppearanceStore): Promise<Appearance> {
  try {
    return parseAppearance(await store.getItem(APPEARANCE_KEY), DEFAULT_APPEARANCE.app);
  } catch {
    return DEFAULT_APPEARANCE.app;
  }
}

export async function writeAppearance(store: AppearanceStore, appearance: Appearance): Promise<void> {
  try {
    await store.setItem(APPEARANCE_KEY, appearance);
  } catch {
    // Not saved: the choice still applies until the app is closed.
  }
}

/** The Match my phone hint on Android (no "iPhone"). */
export const ANDROID_MATCH_HINT = "Follows your phone's Light or Dark setting.";

/** Settings rows, in the board's order (TH7): Match my phone (default) / Light / Dark. */
export const APPEARANCE_OPTIONS: ReadonlyArray<{ value: Appearance; label: string; hint?: string }> = [
  { value: 'system', label: 'Match my phone', hint: "Follows your iPhone's Light or Dark setting." },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
