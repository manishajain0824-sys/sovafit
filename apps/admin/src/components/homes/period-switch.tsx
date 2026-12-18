'use client';

import Link from 'next/link';
import styles from '@/components/ds/ds.module.css';
import { PERIOD_COOKIE, PERIODS, type Period } from '@/lib/period';

/** Week or month. The choice is kept in a cookie, so Home opens the way it was left. */
export function PeriodSwitch({ current }: { current: Period }) {
  return (
    <nav aria-label="Compare by" className={styles.links}>
      {PERIODS.map((p) => (
        <Link
          key={p.value}
          href={`/home/business?period=${p.value}`}
          aria-current={p.value === current ? 'page' : undefined}
          className={styles.linkButton}
          onClick={() => {
            document.cookie = `${PERIOD_COOKIE}=${p.value}; Path=/; Max-Age=31536000; SameSite=Lax`;
          }}
        >
          {p.label}
        </Link>
      ))}
    </nav>
  );
}
