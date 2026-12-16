// The light-theme refresh's rollout switch on its own (no imports), so theme/dynamic-color.android.ts can read it while
// the theme's colours are made, whatever order the modules load in. lib/light-theme-flag.ts re-exports it and explains it.

/** Every client gets the refreshed light theme (not only internal accounts). False = internal accounts only: one OTA. */
export const LIGHT_THEME_EVERYONE = true;
