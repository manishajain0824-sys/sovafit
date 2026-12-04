'use client';

import { useEffect } from 'react';
import { DARK_LOOK_COOKIE, DARK_LOOK_ON, DARK_REFRESH_EVERYONE, darkLookCookie, darkLookOnFromCookie, darkRefreshOn } from '@/lib/dark-refresh';
import { LIGHT_REFRESH_EVERYONE, LOOK_COOKIE, LOOK_ON, lightRefreshOn, lookCookie, lookOnFromCookie } from '@/lib/light-refresh';
import { THEME_COOKIE, browserCookie, defaultAppearance, hasSavedAppearance, themeChrome } from '@/lib/theme';

/**
 * Keeps the light refresh (lib/light-refresh.ts) in step with the coach's switch once it is known: the
 * <html data-look> attribute, the ct-look paint hint the server reads on the next page, and the default appearance
 * (Match my device while on, Dark while off) for a coach who never picked one. `internal` null = not known yet:
 * nothing changes, so a page painted from the hint doesn't flash. The dark refresh (lib/dark-refresh.ts) has its own
 * switch and is kept in step here too.
 */
export function LightRefreshSync({ internal }: { internal: boolean | null }): null {
  useEffect(() => {
    if (internal === null) return;
    syncLightRefresh(lightRefreshOn({ everyone: LIGHT_REFRESH_EVERYONE, internal }));
    syncDarkRefresh(darkRefreshOn({ everyone: DARK_REFRESH_EVERYONE, internal }));
  }, [internal]);
  return null;
}

export function syncLightRefresh(on: boolean): void {
  const root = document.documentElement;
  if (lookOnFromCookie(browserCookie(LOOK_COOKIE)) !== on) document.cookie = lookCookie(on);
  if (on) root.dataset.look = LOOK_ON;
  else delete root.dataset.look;
  if (hasSavedAppearance(browserCookie(THEME_COOKIE))) return;
  const appearance = defaultAppearance(on);
  if (root.dataset.theme === appearance) return;
  // Only the page's own attributes: the <meta> tags in <head> belong to React (shell-layout.tsx explains why).
  root.dataset.theme = appearance;
  root.style.colorScheme = themeChrome(appearance).colorScheme;
}

/**
 * The dark refresh (lib/dark-refresh.ts), its own switch: the <html data-look-dark> attribute and the ct-look-dark paint
 * hint. It never changes the default appearance (that follows the light refresh's switch).
 */
export function syncDarkRefresh(on: boolean): void {
  const root = document.documentElement;
  if (darkLookOnFromCookie(browserCookie(DARK_LOOK_COOKIE)) !== on) document.cookie = darkLookCookie(on);
  if (on) root.dataset.lookDark = DARK_LOOK_ON;
  else delete root.dataset.lookDark;
}
