'use client';

import { useEffect, useId, useRef, useState } from 'react';
import styles from './planner.module.css';

export type MenuItem = { label: string; onSelect: () => void; disabled?: boolean; danger?: boolean };

/**
 * A "⋮" button with a small menu (Planner card and row actions). The menu is fixed to the button, so a card's own
 * clipping never cuts it off; Escape, a tap outside or choosing an item closes it.
 */
export function ActionMenu({ label, items, className }: { label: string; items: MenuItem[]; className?: string }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!at) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
    const close = () => setAt(null);
    const outside = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      btnRef.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [at]);

  function toggle() {
    if (at) return setAt(null);
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 220;
    const height = items.length * 44 + 8;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, r.right - width));
    const top = r.bottom + height > window.innerHeight - 8 ? Math.max(8, r.top - height) : r.bottom;
    setAt({ top, left });
  }

  return (
    <>
      <button ref={btnRef} type="button" className={className ?? styles.menuButton} aria-label={label} aria-haspopup="menu" aria-expanded={at !== null} aria-controls={at ? id : undefined} onClick={toggle}>
        <span aria-hidden="true">⋮</span>
      </button>
      {at ? (
        <div ref={menuRef} id={id} role="menu" aria-label={label} className={styles.menu} style={{ top: at.top, left: at.left }}>
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={it.danger ? `${styles.menuItem} ${styles.menuDanger}` : styles.menuItem}
              disabled={it.disabled}
              onClick={() => {
                setAt(null);
                it.onSelect();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}
