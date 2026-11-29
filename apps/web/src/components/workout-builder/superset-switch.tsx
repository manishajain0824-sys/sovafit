'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';
import type { ExerciseTone } from '@caltracker/shared';
import styles from './builder.module.css';

export type Link = {
  on: boolean;
  /** "Superset Bench Press with Bicep Curl". */
  label: string;
  /** Why it can't change now (a tooltip), or null when it can. */
  blocked: string | null;
  onToggle: () => void;
};

const LinkIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </svg>
);

/**
 * The small "Superset" chip between two exercises (approved Luis builder board, 29 Nov), the same on iPad, desktop
 * and phone. Between two separate exercises it is outlined and joins them; inside a superset's box it sits on the
 * line between two of its exercises, filled in the superset's colour, and splits them there. The visible pill is
 * smaller than its 44 px tap area.
 */
export function SupersetChip({ link }: { link: Link }) {
  const reasonId = useId();
  // Disabled with its reason (UI rules §4.2): still focusable, the reason under it and as its tooltip.
  const blocked = link.blocked !== null;
  const row = (
    <div className={link.on ? styles.supersetDivider : styles.chipRow}>
      <button
        type="button"
        className={styles.supersetChip}
        aria-pressed={link.on}
        aria-label={link.label}
        title={link.blocked ?? undefined}
        aria-disabled={blocked || undefined}
        aria-describedby={blocked ? reasonId : undefined}
        data-link-label={link.label}
        onClick={() => {
          if (!blocked) link.onToggle();
        }}
        data-ph-capture-attribute-label="workout_superset_switch"
      >
        <span className={styles.supersetChipPill}>
          <LinkIcon />
          Superset
        </span>
      </button>
    </div>
  );
  if (!blocked) return row;
  return (
    <div className={styles.chipWithReason} data-on={link.on ? '' : undefined}>
      {row}
      <p id={reasonId} className={styles.chipReason}>
        {link.blocked}
      </p>
    </div>
  );
}

/**
 * A superset's exercises in one box: the superset's colour as a bar on the left and a thin outline, the exercises
 * one under the other with a line (and its "Superset" chip) between them. Named for screen readers as a group.
 */
export function SupersetBox({ tone, label, children }: { tone: ExerciseTone; label: string; children: ReactNode }) {
  return (
    // The colour as --box-tone (not data-tone, which marks an exercise's own badge).
    <div role="group" aria-label={label} className={styles.supersetBox} style={{ '--box-tone': `var(--ct-${tone})` } as CSSProperties}>
      {children}
    </div>
  );
}
