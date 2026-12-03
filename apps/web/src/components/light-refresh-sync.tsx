'use client';

import { useEffect } from 'react';
import { LIGHT_REFRESH_EVERYONE, LOOK_COOKIE, LOOK_ON, lightRefreshOn, lookCookie, lookOnFromCookie } from '@/lib/light-refresh';
import { THEME_COOKIE, browserCookie, defaultAppearance, hasSavedAppearance, themeChrome } from '@/lib/theme';

/**
 * Keeps the light refresh (lib/light-refresh.ts) in step with the coach's switch once it is known: the
 * <html data-look> attribute, the ct-look paint hint the server reads on the next page, and the default appearance
 * (Match my device while on, Dark while off) for a coach who never picked one. `internal` null = not known yet:
 * nothing changes, so a page painted from the hint doesn't flash.
 */
export function LightRefreshSync({ internal }: { internal: boolean | null }): null {
  useEffect(() => {
    if (internal === null) return;
    syncLightRefresh(lightRefreshOn({ everyone: LIGHT_REFRESH_EVERYONE, internal }));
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
