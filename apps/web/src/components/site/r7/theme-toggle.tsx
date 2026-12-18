'use client';

import { useSyncExternalStore } from 'react';

/** Where the visitor's choice is kept. Unset: the page follows the device. */
export const THEME_KEY = 'sf-theme';
/** The attribute that tells the page's own Light | Dark pictures and switch which half is on. <html data-theme> (the colour tokens) follows it. */
export const THEME_ATTR = 'data-sf-theme';

/** Runs before first paint (inline, with the page's nonce), so a saved choice never flashes the other theme. */
export const THEME_BOOT = `var h=document.documentElement,t=null;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}if(t==='light'||t==='dark'){h.setAttribute('${THEME_ATTR}',t);h.setAttribute('data-theme',t)}else h.setAttribute('data-theme','system')`;

type Theme = 'light' | 'dark';
const CHANGED = 'sf-theme-change';

function currentTheme(): Theme {
  const set = document.documentElement.getAttribute(THEME_ATTR);
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function subscribe(cb: () => void) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', cb);
  window.addEventListener(CHANGED, cb);
  return () => {
    mq.removeEventListener('change', cb);
    window.removeEventListener(CHANGED, cb);
  };
}

function choose(next: Theme) {
  document.documentElement.setAttribute(THEME_ATTR, next);
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * "Theme: Light | Dark" (footer bar, and the phone menu). Which half looks chosen is drawn by CSS from the same
 * attribute and media query, so it is right before this hydrates; aria-pressed follows once it has.
 */
export function ThemeSwitch({ className, id }: { className?: string | undefined; id: string }) {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => null);
  return (
    <div className={className} role="group" aria-labelledby={id} data-theme-switch="">
      <span id={id}>Theme</span>
      {(['light', 'dark'] as const).map((t) => (
        <button
          key={t}
          type="button"
          data-v={t}
          aria-pressed={theme === null ? undefined : theme === t}
          onClick={() => choose(t)}
        >
          {t === 'light' ? 'Light' : 'Dark'}
        </button>
      ))}
    </div>
  );
}
