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
 * The builder's round "..." button (computer and iPad) and its panel: Pick one, Section, Reorder. Section opens the
 * workspace's section types in the same panel. The panel is a labelled group opened by the button (not role="menu":
 * it can hold the Custom text box, which a menu may not). Keyboard like the other ⋯ menus: arrows move between
 * buttons, Escape closes and returns focus, a tap outside or Back closes.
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
  const panelRef = useRef<HTMLDivElement>(null);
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

  // A row that turns off while the panel is open (the workout fills up, or drops under two items) must not take the
  // keyboard's place with it: focus moves to the first row still on.
  useEffect(() => {
    if (!open) return;
    const at = document.activeElement;
    if (!at || !panelRef.current?.contains(at) || (at as HTMLButtonElement).disabled) enabled()[0]?.focus();
  }, [open, full, sectionsFull, canReorder]);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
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

  // Closing hands focus back to the "..." button first; an action that opens a window (Reorder, the exercise picker)
  // then takes focus on purpose, and gives it back to the button when it closes.
  function closeToButton() {
    setOpen(false);
    buttonRef.current?.focus();
  }
  function pick(action: () => void) {
    closeToButton();
    action();
  }

  return (
    <div
      ref={wrapRef}
      className={styles.moreMenuWrap}
      // Tabbing out of the menu closes it. Not focus going nowhere, or to something around the menu: Safari (iPad and
      // Mac) never focuses a tapped button, it focuses the nearest focusable element around it (the page's
      // <main tabindex="-1">) before the click, and closing then took the row away before its click landed.
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (open && to && !wrapRef.current?.contains(to) && !to.contains(wrapRef.current)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={buttonRef}
        className={styles.moreMenuButton}
        aria-label="More"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        data-ph-capture-attribute-label="workout_more_menu"
      >
        <Icon name="dots" size={20} />
      </button>
      {open ? (
        <div id={menuId} ref={panelRef} role="group" aria-label="More" className={styles.moreMenu} onKeyDown={onKey}>
          <div className={styles.moreMenuItem}>
            <button
              type="button"
              className={styles.moreMenuRow}
              disabled={full}
              onClick={() => pick(onPickOne)}
              data-ph-capture-attribute-label="workout_add_pick_one"
              data-ph-safe=""
            >
              <MoreRowBody id="pickOne" />
            </button>
          </div>
          <div className={styles.moreMenuItem}>
            <AddSectionMenu
              full={sectionsFull}
              types={types ?? undefined}
              onAdd={(name) => {
                closeToButton();
                onAddSection(name);
              }}
              onEditList={() => {
                closeToButton();
                setEditing(true);
              }}
              trigger={<MoreRowBody id="section" />}
              triggerClassName={cx(styles.moreMenuRow)}
            />
          </div>
          <div className={styles.moreMenuItem}>
            <button
              type="button"
              className={styles.moreMenuRow}
              disabled={!canReorder}
              onClick={() => pick(onReorder)}
              data-ph-capture-attribute-label="workout_reorder"
            >
              <MoreRowBody id="reorder" />
            </button>
          </div>
        </div>
      ) : null}
      {editing ? (
        <SectionTypesDialog initial={types ?? []} onSaved={(t) => setTypes(t)} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  );
}
