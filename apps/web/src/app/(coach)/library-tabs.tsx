'use client';

import { useLayoutEffect, useRef } from 'react';
import Link from 'next/link';
import { cx } from '@/components/ui/cx';
import styles from './library.module.css';

const TABS = [
  { href: '/workouts', label: 'Workouts' },
  { href: '/exercises', label: 'Exercises' },
  { href: '/programs', label: 'Programs' },
  { href: '/calculators', label: 'Calculators' },
  { href: '/planner', label: 'Planner' },
] as const;

/** The row at the top of the Workouts, Exercises, Programs, Calculators and Planner pages, to switch between them without the Library menu.
 * Corrective and Forms moved to Assessments (AS1). On a phone the row scrolls sideways by itself, starting with the
 * current tab in view. */
export function LibraryTabs({ current }: { current: (typeof TABS)[number]['href'] }) {
  const listRef = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const on = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !on || list.scrollWidth <= list.clientWidth) return;
    const right = on.offsetLeft + on.offsetWidth - list.clientWidth;
    if (right > list.scrollLeft) list.scrollLeft = right + 8;
  }, [current]);
  return (
    <nav aria-label="Library sections">
      <ul ref={listRef} className={styles.tabs}>
        {TABS.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              className={cx(styles.tab, t.href === current && styles.tabOn)}
              aria-current={t.href === current ? 'page' : undefined}
              data-ph-capture-attribute-label={`library_tab_${t.href.slice(1)}`}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
