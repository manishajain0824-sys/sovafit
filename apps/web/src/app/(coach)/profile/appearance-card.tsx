'use client';

import { useState, type ReactNode } from 'react';
import type { Appearance } from '@caltracker/design-tokens';
import { Card } from '@/components/ui';
import { applyAppearance } from '@/lib/theme';
import styles from './profile.module.css';

const OPTIONS: { value: Appearance; label: string; icon: ReactNode }[] = [
  {
    value: 'system',
    label: 'Match my device',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
        <path d="M11 18.5h2" />
      </svg>
    ),
  },
  {
    value: 'light',
    label: 'Light',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </svg>
    ),
  },
  {
    value: 'dark',
    label: 'Dark',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      </svg>
    ),
  },
];

/**
 * Profile › Appearance (TH7): Match my device / Light / Dark, a three-part switch. A tap applies at once (no Save) and
 * is kept for this browser in a cookie, so the server draws the next page in the same theme from its first paint.
 */
/** `fallback`: the default when nothing is saved (Dark, or Match my device while the light refresh is on). */
export function AppearanceCard({ initial, fallback = 'dark' }: { initial: Appearance; fallback?: Appearance }) {
  const [appearance, setAppearance] = useState(initial);
  const pick = (value: Appearance) => {
    setAppearance(value);
    applyAppearance(value);
  };
  return (
    <Card className={styles.card} aria-labelledby="appearance-heading">
      <h2 id="appearance-heading" className={styles.sectionHeading}>Appearance</h2>
      <div role="radiogroup" aria-labelledby="appearance-heading" aria-describedby="appearance-note" className={styles.themeSwitch}>
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={appearance === o.value}
            className={styles.themeOption}
            data-ph-safe=""
            onClick={() => pick(o.value)}
            onKeyDown={(e) => {
              const i = OPTIONS.findIndex((x) => x.value === o.value);
              const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const next = OPTIONS[(i + step + OPTIONS.length) % OPTIONS.length]!;
              pick(next.value);
              const group = e.currentTarget.parentElement;
              group?.querySelectorAll<HTMLButtonElement>('[role=radio]')[OPTIONS.indexOf(next)]?.focus();
            }}
            tabIndex={appearance === o.value ? 0 : -1}
          >
            {o.icon}
            <span>{o.label}</span>
          </button>
        ))}
      </div>
      <p id="appearance-note" className={styles.caption} data-ph-safe="">
        {fallback === 'system' ? 'Match my device is the default on the coach site.' : 'Dark is the default on the coach site.'} Saved for this
        browser.
      </p>
    </Card>
  );
}
