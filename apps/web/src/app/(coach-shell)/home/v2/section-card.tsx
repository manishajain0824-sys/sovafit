'use client';

import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { cx } from '@/components/ui/cx';
import styles from './v2.module.css';

export const Chevron = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/**
 * One section of the redesigned Home: a card with its heading, an optional link ("View all") and the chevron that
 * collapses it to the heading. `count` follows the title. `bare` draws no card (Search, Quick actions).
 */
export function SectionCard({
  sectionKey,
  title,
  count,
  link,
  extra,
  collapsed,
  onToggle,
  wide = false,
  bare = false,
  children,
}: {
  sectionKey: string;
  title: string;
  count?: number | undefined;
  link?: { href: string; label: string } | undefined;
  /** Beside the title (the period picker). */
  extra?: ReactNode;
  collapsed: boolean;
  /** Absent: not collapsible (Search). */
  onToggle?: (() => void) | undefined;
  wide?: boolean;
  bare?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const bodyId = `${id}-body`;
  const headingId = `${id}-heading`;
  const chevron = onToggle ? (
    <button
      type="button"
      className={styles.chevron}
      aria-expanded={!collapsed}
      aria-controls={bodyId}
      aria-label={collapsed ? `Show ${title}` : `Collapse ${title}`}
      onClick={onToggle}
    >
      <Chevron />
    </button>
  ) : null;
  const marks = { 'data-home-section': sectionKey, 'data-collapsed': collapsed ? '' : undefined };
  // Search and Quick actions: no card and no visible heading while open, the chevron at the end of the row.
  if (bare && !collapsed) {
    return (
      <section aria-labelledby={headingId} className={cx(styles.plain, wide && styles.wide)} {...marks}>
        <h2 id={headingId} className={styles.srOnly}>
          {title}
        </h2>
        <div className={styles.bareRow}>
          <div id={bodyId} className={styles.bareBody}>
            {children}
          </div>
          {chevron}
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby={headingId} className={cx(styles.card, wide && styles.wide)} {...marks}>
      <div className={styles.cardHead}>
        <h2 id={headingId} className={styles.cardTitle}>
          {title}
          {count !== undefined && count > 0 ? <span className={styles.count}>{count}</span> : null}
        </h2>
        {!collapsed ? extra : null}
        {link && !collapsed ? (
          <Link href={link.href} className={styles.headLink}>
            {link.label}
            <span aria-hidden="true">&nbsp;›</span>
          </Link>
        ) : null}
        {chevron}
      </div>
      <div id={bodyId} hidden={collapsed}>
        {collapsed ? null : children}
      </div>
    </section>
  );
}
