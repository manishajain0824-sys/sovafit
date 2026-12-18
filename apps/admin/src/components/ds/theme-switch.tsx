'use client';

import { useState } from 'react';
import { parseTheme, THEMES, themeCookie, type Theme } from '@/lib/theme';
import styles from './theme-switch.module.css';

/** Light / Dark / Auto. Applied at once and remembered in this browser. `initial` comes from the cookie. */
export function ThemeSwitch({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const pick = (next: Theme) => {
    document.documentElement.dataset.theme = next;
    document.cookie = themeCookie(next);
    setTheme(next);
  };
  return (
    <label className={styles.field}>
      <span>Appearance</span>
      <select className={styles.select} value={theme} onChange={(e) => pick(parseTheme(e.target.value))}>
        {THEMES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
    </label>
  );
}
