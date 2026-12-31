'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { shouldOpenUp } from '@/components/calendar/menu-placement';
import { cx } from '@/components/ui/cx';
import styles from './more-menu.module.css';
import { useBackLayer } from '@/lib/open-layer';

export type MoreMenuItem = {
  label: string;
  onSelect: () => void;
  /** Destructive (Delete…): shown in red. */
  danger?: boolean;
  /** A small line icon before the label (decorative). */
  icon?: ReactNode;
  disabled?: boolean;
  /**
   * Can't be used right now (Move up on the first row): dimmed and announced as unavailable (aria-disabled), but it
   * stays focusable and in the arrow-key order (UI rules §4.2); choosing it does nothing.
   */
  unavailable?: boolean;
  /**
   * A short line under the label, read with it: why it is unavailable ("An exercise keeps at least 1 set."), or what
   * the item does ("One workout on a day you pick").
   */
  hint?: string;
};

/**
 * A "⋯" button with a short menu of actions. Keyboard-driven like the other ⋯ menus: arrows move, Escape closes and
 * returns focus, Tab or a tap outside closes. Opens upward when there's no room below. `label` names both the button
 * and the menu ("More for this post").
 */
export function MoreMenu({
  label,
  items,
  disabled = false,
  busy = false,
  sheetOnPhone = false,
  sheetRows = false,
  title,
  trigger,
  className,
  preferUp,
}: {
  label: string;
  items: MoreMenuItem[];
  disabled?: boolean;
  /** An action from this menu is running (for example Resend invite). */
  busy?: boolean;
  /** On a phone the menu is an action sheet along the bottom of the screen, over a dimmed page (UI rules §5.5). */
  sheetOnPhone?: boolean;
  /** With `sheetOnPhone`: a grab bar, each action a filled row with its icon in a box, and Cancel under them. */
  sheetRows?: boolean;
  /** A short line at the top of the phone action sheet saying what it is for ("Biceps · only for Maya"). */
  title?: string | undefined;
  /**
   * A text button instead of "⋯" (the Clients list's Assign): `text` is what it shows, `className` how it looks (e.g.
   * the kit's quiet compact button). `label` still names it and the menu.
   */
  trigger?: { text: string; className: string } | undefined;
  className?: string | undefined;
  /** Open above the button when there is room (a menu that would cover the box below it, like a comment's). */
  preferUp?: boolean | undefined;
}) {
  const [open, setOpen] = useState(false);
  // Back (and iOS swipe-back) closes the menu, not the page.
  useBackLayer(open, () => setOpen(false));
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (open && button && menu) {
      const roomAbove = button.getBoundingClientRect().top - menu.getBoundingClientRect().height >= 8;
      menu.dataset.placement = (preferUp && roomAbove) || shouldOpenUp(button, menu) ? 'up' : 'down';
    }
  }, [open, preferUp]);

  useEffect(() => {
    if (!open) return;
    itemsRef.current.find((el) => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true')?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function onMenuKey(e: KeyboardEvent<HTMLUListElement>) {
    // Cancel counts only where it is shown (the phone sheet).
    const cancel = cancelRef.current?.offsetParent ? cancelRef.current : null;
    const els = [...itemsRef.current, cancel].filter((x): x is HTMLButtonElement => x != null && !x.disabled);
    const at = els.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      els[(at + step + els.length) % els.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div ref={wrapRef} className={cx(styles.wrap, sheetOnPhone && styles.sheetOnPhone, sheetRows && styles.sheetRows, className)}>
      <button
        type="button"
        ref={buttonRef}
        className={trigger ? trigger.className : styles.button}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        aria-busy={busy || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger ? (
          trigger.text
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        )}
      </button>
      {open && sheetOnPhone ? (
        // Phone action sheet: the dimmed backdrop takes the tap that closes it, so it never reaches the row beneath.
        <div className={styles.backdrop} aria-hidden="true" onClick={() => setOpen(false)} />
      ) : null}
      {open ? (
        <ul id={menuId} ref={menuRef} role="menu" aria-label={label} className={styles.menu} onKeyDown={onMenuKey}>
          {sheetRows ? <li role="none" className={styles.grab} aria-hidden="true" /> : null}
          {sheetOnPhone && title ? (
            // Seen on the phone sheet only; the menu's name already says what it is for.
            <li role="none" className={styles.sheetTitle}>
              <span aria-hidden="true">{title}</span>
            </li>
          ) : null}
          {items.map((item, i) => (
            <li role="none" key={item.label} className={item.danger && i > 0 ? styles.separated : undefined}>
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[i] = el;
                }}
                className={cx(styles.item, item.danger && styles.danger, item.icon != null && Boolean(item.hint) && styles.described)}
                disabled={item.disabled}
                aria-disabled={item.unavailable || undefined}
                onClick={() => {
                  if (item.unavailable) return;
                  setOpen(false);
                  buttonRef.current?.focus();
                  item.onSelect();
                }}
              >
                {sheetRows && item.icon ? <span className={styles.iconBox}>{item.icon}</span> : item.icon}
                {item.hint ? (
                  <span className={styles.itemText}>
                    <span>{item.label}</span>
                    <span className={styles.itemHint}>{item.hint}</span>
                  </span>
                ) : (
                  item.label
                )}
              </button>
            </li>
          ))}
          {sheetRows ? (
            <li role="none" className={styles.cancelRow}>
              <button
                type="button"
                role="menuitem"
                ref={cancelRef}
                className={styles.cancel}
                onClick={() => {
                  setOpen(false);
                  buttonRef.current?.focus();
                }}
              >
                Cancel
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
