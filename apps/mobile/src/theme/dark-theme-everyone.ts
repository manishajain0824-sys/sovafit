// The dark-theme refresh's rollout switch on its own (no imports), so theme/android-start.ts can read it while the
// theme's colours are made on Android, whatever order the modules load in. lib/dark-theme-flag.ts re-exports it and explains it.

/** Every client gets the refreshed dark theme (not only internal accounts). False = internal accounts only. */
export const DARK_THEME_EVERYONE = false;
