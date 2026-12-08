'use client';

import { useSyncExternalStore } from 'react';

/** Where the visitor's choice is kept. Unset: the page follows the device. */
export const THEME_KEY = 'sf-theme';
/** The attribute on <html> that pins Light or Dark (the coach app's own data-theme is left alone). */
export const THEME_ATTR = 'data-sf-theme';

/** Runs before first paint (inline, with the page's nonce), so a saved choice never flashes the other theme. */
export const THEME_BOOT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.setAttribute('${THEME_ATTR}',t)}catch(e){}`;

type Theme = 'light' | 'dark';

function currentTheme(): Theme {
  const set = document.documentElement.getAttribute(THEME_ATTR);
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const CHANGED = 'sf-theme-change';

function subscribe(cb: () => void) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', cb);
  window.addEventListener(CHANGED, cb);
  return () => {
    mq.removeEventListener('change', cb);
    window.removeEventListener(CHANGED, cb);
  };
}

/** Light / Dark switch. The icon is drawn by CSS from the same attribute, so it is right before this hydrates. */
export function ThemeToggle({ className }: { className?: string | undefined }) {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => null);
  const flip = () => {
    const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute(THEME_ATTR, next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Private mode: the choice lasts until the page is closed.
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return (
    <button
      type="button"
      className={className}
      onClick={flip}
      data-theme-toggle=""
      aria-label={theme === 'dark' ? 'Switch to light theme' : theme === 'light' ? 'Switch to dark theme' : 'Switch light or dark theme'}
    >
      <svg data-icon="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" />
        <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
      </svg>
      <svg data-icon="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6Z" />
      </svg>
    </button>
  );
}
