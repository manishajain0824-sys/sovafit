'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { FitChip } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import styles from './plans.module.css';

const PATHS: Record<FitChip['icon'], string> = {
  tick: 'M5 12.5l4.5 4.5L19 7.5',
  down: 'M12 5v13M6 13l6 6 6-6',
  up: 'M12 19V6M6 11l6-6 6 6',
  dash: 'M7 12h10',
};

/**
 * The day-total chip (owner, 17 Dec): a tick when the day fits, an arrow with the percent when it is under or over, a
 * dashed dash on a free day. No words on the chip; the meaning is its aria-label and a tap popover (touch has no hover).
 */
export function FitChipButton({ chip }: { chip: FitChip }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return () => {};
    const off = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', off);
    document.addEventListener('keydown', off);
    return () => {
      document.removeEventListener('pointerdown', off);
      document.removeEventListener('keydown', off);
    };
  }, [open]);

  return (
    <span className={styles.chipWrap} ref={wrap}>
      <button
        type="button"
        className={cx(styles.chipBtn, chip.icon === 'tick' ? styles.chipTick : chip.icon === 'dash' ? styles.chipDash : styles.chipArrow)}
        aria-label={chip.label}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        title={chip.label}
        data-testid="day-chip"
        data-fit={chip.icon}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" strokeDasharray={chip.icon === 'dash' ? '3 3' : undefined}>
          <path d={PATHS[chip.icon]} />
        </svg>
        {chip.text ? <span aria-hidden="true">{chip.text}</span> : null}
      </button>
      {open ? (
        <span id={id} role="status" className={styles.chipPop}>
          {chip.label}
        </span>
      ) : null}
    </span>
  );
}
