'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, type ReactNode } from 'react';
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
  renderSelf,
  summary,
  children,
}: {
  sectionKey: string;
  title: string;
  count?: number | undefined;
  /** A link at the heading's end; `short` is its label on a phone (the full label stays its accessible name). */
  link?: { href: string; label: string; short?: string } | undefined;
  /** Beside the title (the period picker). */
  extra?: ReactNode;
  collapsed: boolean;
  /** Absent: not collapsible (Search, Quick actions, Run an assessment). */
  onToggle?: (() => void) | undefined;
  wide?: boolean;
  bare?: boolean;
  /**
   * For a block that draws its own heading (Run an assessment, Pinned forms): while open it is drawn as it is, given
   * the chevron to place (none for Run an assessment); collapsed it is the usual card with the title.
   */
  renderSelf?: ((chevron: ReactNode) => ReactNode) | undefined;
  /** Collapsed: a one-line summary beside the heading ("6 clients · 82% · 5 PRs"). */
  summary?: string | undefined;
  children?: ReactNode;
}) {
  const id = useId();
  const bodyId = `${id}-body`;
  const headingId = `${id}-heading`;
  // Open and collapsed draw different trees for some sections (bare, renderSelf), so the chevron is a new button after
  // a toggle: focus goes back to it, or a keyboard user would land at the top of the page.
  const chevronRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    if (chevronRef.current && document.activeElement !== chevronRef.current) chevronRef.current.focus();
  }, [collapsed]);
  const chevron = onToggle ? (
    <button
      ref={chevronRef}
      type="button"
      className={styles.chevron}
      aria-expanded={!collapsed}
      aria-controls={bodyId}
      aria-label={collapsed ? `Show ${title}` : `Collapse ${title}`}
      onClick={() => {
        refocus.current = true;
        onToggle();
      }}
    >
      <Chevron />
    </button>
  ) : null;
  const marks = { 'data-home-section': sectionKey, 'data-collapsed': collapsed ? '' : undefined };
  if (renderSelf && !collapsed) {
    return (
      <section aria-label={title} className={cx(bare ? styles.plain : styles.card, wide && styles.wide)} {...marks}>
        <div id={bodyId} className={styles.selfBody}>
          {renderSelf(chevron)}
        </div>
      </section>
    );
  }
  // Search and Quick actions: no card and no visible heading while open (a chevron, if any, at the end of the row).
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
        {collapsed && summary ? (
          <span className={styles.summary} data-section-summary="">
            {summary}
          </span>
        ) : null}
        {!collapsed ? extra : null}
        {link && !collapsed ? (
          <Link href={link.href} className={styles.headLink} aria-label={link.short ? link.label : undefined}>
            {link.short ? (
              <>
                <span className={styles.longLabel}>{link.label}</span>
                <span className={styles.shortLabel}>{link.short}</span>
              </>
            ) : (
              link.label
            )}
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
