'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import styles from './planner.module.css';

/**
 * Save Changes in a program week asks the Only this program / Also update Library question for each changed workout
 * in turn: the queue holds the ones still to ask, minus any no longer changed (saved or discarded meanwhile).
 */
export function nextToAsk(queue: readonly string[], dirty: readonly string[]): { ask: string | null; rest: string[] } {
  const live = queue.filter((id) => dirty.includes(id));
  return { ask: live[0] ?? null, rest: live.slice(1) };
}

/** The status line after a Library Save Changes: all saved, or how many failed. */
export function saveAllMessage(saved: number, tried: number): string {
  return saved === tried ? `Saved ${tried} workouts in the Library.` : `Saved ${saved} of ${tried}, ${tried - saved} failed. The rest are still unsaved.`;
}

/** "Analytics": brings Program Overview into view and moves focus to its heading. */
export function jumpToOverview() {
  const h = document.getElementById('planner-overview-h');
  if (!h) return;
  h.scrollIntoView({ behavior: 'smooth', block: 'start' });
  h.focus({ preventScroll: true });
}

export type ToolbarOption = { key: string; label: string; on: boolean; toggle: () => void };

/** Options menu: each item is a checkbox (Mark repeats, Show load, Show anatomy). Escape or a tap outside closes it. */
export function OptionsMenu({ options }: { options: ToolbarOption[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>('[role="menuitemcheckbox"]')?.focus();
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      rootRef.current?.querySelector<HTMLElement>('button[aria-haspopup]')?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  }

  return (
    <div className={styles.options} ref={rootRef} onKeyDown={onKeyDown}>
      <Button variant="secondary" size="compact" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen((v) => !v)} data-ph-capture-attribute-label="planner_options">
        Options
      </Button>
      {open ? (
        <div id={menuId} role="menu" aria-label="Options" className={styles.optionsMenu}>
          {options.map((o) => (
            <button key={o.key} type="button" role="menuitemcheckbox" aria-checked={o.on} className={styles.optionsItem} onClick={o.toggle}>
              <span className={styles.optionsCheck} aria-hidden="true">
                {o.on ? '✓' : ''}
              </span>
              {o.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
