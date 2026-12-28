'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { SectionType } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import styles from './builder.module.css';
import { AddSectionMenu, useSectionTypes } from './add-section-menu';
import { Icon, type IconName } from './icons';
import { SectionTypesDialog } from './section-types-dialog';
import { useBackLayer } from '@/lib/open-layer';

export type MoreRowId = 'pickOne' | 'section' | 'reorder';

/** The three rows, in order, with the words of the approved drawing. The computer menu and the phone's More sheet both read this. */
export const MORE_ROWS: readonly { id: MoreRowId; icon: IconName; title: string; subtitle: string }[] = [
  { id: 'pickOne', icon: 'pickOne', title: 'Pick one', subtitle: 'Client picks one of a few exercises' },
  { id: 'section', icon: 'section', title: 'Section', subtitle: 'A heading, like Warm-up' },
  { id: 'reorder', icon: 'reorder', title: 'Reorder', subtitle: 'Change the order' },
];

/** A row's icon, title and subtitle. */
export function MoreRowBody({ id }: { id: MoreRowId }) {
  const row = MORE_ROWS.find((r) => r.id === id)!;
  return (
    <>
      <Icon name={row.icon} />
      <span className={styles.moreText}>
        <strong>{row.title}</strong>
        <span className={styles.caption}>{row.subtitle}</span>
      </span>
    </>
  );
}

type Props = {
  /** The workout holds the most exercises it can. */
  full: boolean;
  sectionsFull: boolean;
  /** Reorder needs at least two items. */
  canReorder: boolean;
  onPickOne: () => void;
  onReorder: () => void;
  onAddSection: (name: string) => void;
  /** The workspace's section types when the page already has them. */
  types?: SectionType[] | undefined;
};

/**
 * The builder's round "..." button (computer and iPad) and its menu: Pick one, Section, Reorder. Section opens the
 * workspace's section types in the same panel. Keyboard like the other ⋯ menus: arrows move, Escape closes and returns
 * focus, a tap outside or Back closes.
 */
export function BuilderMoreMenu({ full, sectionsFull, canReorder, onPickOne, onReorder, onAddSection, types: given }: Props) {
  const [open, setOpen] = useState(false);
  // Back (and iOS swipe-back) closes the menu, not the page.
  useBackLayer(open, () => setOpen(false));
  const [types, setTypes] = useSectionTypes(given);
  // The list's window belongs here, not to the Section row: it opens after the menu has closed.
  const [editing, setEditing] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const enabled = () => [...(panelRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];

  useEffect(() => {
    if (!open) return;
    enabled()[0]?.focus();
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function onKey(e: KeyboardEvent<HTMLUListElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && (e.target as HTMLElement).tagName === 'BUTTON') {
      e.preventDefault();
      const els = enabled();
      const at = els.indexOf(document.activeElement as HTMLButtonElement);
      els[(at + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
    }
  }

  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div
      ref={wrapRef}
      className={styles.moreMenuWrap}
      // Tabbing out of the menu closes it.
      onBlur={(e) => {
        if (open && e.relatedTarget && !wrapRef.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={buttonRef}
        className={styles.moreMenuButton}
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        data-ph-capture-attribute-label="workout_more_menu"
      >
        <Icon name="dots" size={20} />
      </button>
      {open ? (
        <ul id={menuId} ref={panelRef} role="menu" aria-label="More" className={styles.moreMenu} onKeyDown={onKey}>
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className={styles.moreMenuRow}
              disabled={full}
              onClick={pick(onPickOne)}
              data-ph-capture-attribute-label="workout_add_pick_one"
              data-ph-safe=""
            >
              <MoreRowBody id="pickOne" />
            </button>
          </li>
          <li role="none">
            <AddSectionMenu
              full={sectionsFull}
              types={types ?? undefined}
              onAdd={(name) => {
                setOpen(false);
                onAddSection(name);
              }}
              onEditList={() => {
                setOpen(false);
                setEditing(true);
              }}
              trigger={<MoreRowBody id="section" />}
              triggerClassName={cx(styles.moreMenuRow)}
              triggerRole="menuitem"
            />
          </li>
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className={styles.moreMenuRow}
              disabled={!canReorder}
              onClick={pick(onReorder)}
              data-ph-capture-attribute-label="workout_reorder"
            >
              <MoreRowBody id="reorder" />
            </button>
          </li>
        </ul>
      ) : null}
      {editing ? (
        <SectionTypesDialog initial={types ?? []} onSaved={(t) => setTypes(t)} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  );
}
