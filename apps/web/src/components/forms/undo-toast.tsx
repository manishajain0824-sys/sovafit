'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styles from './forms.module.css';

/**
 * "Sent to Vera · Undo" (board QN5): one at a time, bottom centre, gone after about 5 seconds (UI rules §10). The
 * client's push waits 15 seconds in the database, so an Undo in time means they never hear of it. It stays while the
 * pointer is over it or it has focus, then 3 seconds more.
 *
 * `announced`: the page reads the words out itself through a permanent live region (useUndoNotice), so this is not
 * one. `takeFocus`: focus goes to Undo (what was removed from the keyboard). `onEscape`: closes the toast, given where
 * the focus came from. Without it Escape does nothing, because closing can carry out what Undo would have stopped
 * (discarding a form).
 */
export function UndoToast({ text, onUndo, onDone, undoLabel = 'Undo', inline = false, announced = false, takeFocus = false, onEscape }: { text: string; onUndo?: (() => void) | undefined; onDone: () => void; undoLabel?: string; inline?: boolean; announced?: boolean; takeFocus?: boolean; onEscape?: ((cameFrom: HTMLElement | null) => void) | undefined }) {
  // The latest onDone, so a re-render of the page doesn't restart the 5 seconds.
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  const [held, setHeld] = useState(false);
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (held) return;
    const t = setTimeout(() => done.current(), left ? 3000 : 5000);
    return () => clearTimeout(t);
  }, [text, held, left]);
  const release = () => {
    setHeld(false);
    setLeft(true);
  };
  const button = useRef<HTMLButtonElement>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!takeFocus) return;
    // After the page has put focus where it wants it (the menu's button, the next row).
    const frame = requestAnimationFrame(() => {
      cameFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      button.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [takeFocus]);
  const lift = useAboveDraftNote(!inline);
  if (typeof document === 'undefined') return null;
  const body = (
    <div
      className={styles.toast}
      data-testid="undo-toast"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={release}
      onFocus={() => setHeld(true)}
      onBlur={release}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !onEscape) return;
        e.preventDefault();
        e.stopPropagation();
        onEscape(cameFrom.current);
      }}
    >
      <span>{text}</span>
      {onUndo ? (
        <button type="button" ref={button} className={styles.toastAction} onClick={onUndo} data-ph-capture-attribute-label="form_undo">
          {undoLabel}
        </button>
      ) : null}
    </div>
  );
  // `inline`: drawn where it is placed (the phone's bottom bar draws it above its buttons), not fixed to the corner.
  const live = announced ? {} : ({ role: 'status', 'aria-live': 'polite' } as const);
  if (inline) return <div {...live}>{body}</div>;
  return createPortal(
    <div className={styles.toastRegion} {...live} data-overlay-edge="bottom" data-undo-region="" style={lift === null ? undefined : { bottom: lift }}>
      {body}
    </div>,
    document.body,
  );
}

type Notice = { key: number; text: string; undo: (() => string | null) | null; targets: UndoTargets; keyboard: boolean };

/** Selectors for focus once the Undo button is gone: what came back, then the nearest rows, nearest first. */
export type UndoTargets = { item: string; near: readonly string[] };

/** Where to go when no row is left: the page's Add buttons carry this attribute. */
const ADD = '[data-undo-fallback]';

/** Whether what is focused now was reached with the keyboard. */
function usingKeyboard(): boolean {
  try {
    return document.activeElement?.matches(':focus-visible') ?? false;
  } catch {
    return false;
  }
}

/**
 * "Removed … · Undo" for a page that edits its own document. One at a time: a newer one replaces it (own key, so its
 * time restarts). `undo` puts the thing back and returns null, or says why it can't, which then shows in place of the
 * toast's words. Whenever the toast goes while it has the focus, the focus goes to `targets`, never to the page body.
 * The page renders `announcer` at all times: a live region that appears together with its words is often not read.
 */
export function useUndoNotice(inline: boolean) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [said, setSaid] = useState({ n: 0, text: '' });
  // The same words twice in a row are still a change to read (an invisible space).
  const say = (text: string) => setSaid((s) => ({ n: s.n + 1, text: text === '' ? '' : `${text}${s.n % 2 ? '\u00a0' : ''}` }));
  /** Changes the toast; if that takes away the button that has the focus, the focus moves on first to what is left. */
  const change = (n: Notice | null, to: Notice | null, first: HTMLElement | null = null) => {
    const active = document.activeElement;
    const mine = n !== null && active instanceof HTMLElement && active.closest('[data-testid="undo-toast"]') !== null;
    const keyboard = usingKeyboard();
    const dialog = mine ? active.closest<HTMLElement>('dialog, [role="dialog"]') : null;
    setNotice(to);
    if (mine) requestAnimationFrame(() => focusNext(n.targets, first, dialog, keyboard));
  };
  const dismiss = () => change(notice, null);
  const undo = (n: Notice) => {
    const why = n.undo!();
    change(n, why === null ? null : { ...n, key: n.key + 1, text: why, undo: null, keyboard: false });
    say(why ?? 'Undone.');
  };
  const toast: ReactNode = notice ? (
    <UndoToast
      key={notice.key}
      text={notice.text}
      inline={inline}
      announced
      takeFocus={notice.keyboard}
      onDone={dismiss}
      onEscape={(cameFrom) => change(notice, null, cameFrom)}
      onUndo={notice.undo ? () => undo(notice) : undefined}
    />
  ) : null;
  return {
    show: (text: string, targets: UndoTargets, undoIt: () => string | null) => {
      setNotice((n) => ({ key: (n?.key ?? 0) + 1, text, undo: undoIt, targets, keyboard: usingKeyboard() }));
      say(`${text}. Undo is at the bottom.`);
    },
    dismiss,
    toast,
    announcer: (
      <p role="status" aria-live="polite" className={styles.srOnly} data-testid="undo-announcer">
        {said.text}
      </p>
    ) as ReactNode,
  };
}

/**
 * Focus after the Undo button went: where it came from (Escape), what came back, the nearest row, the Add button, and
 * in a window whose page behind can't take focus, that window's first button. The page scrolls to it only for a
 * keyboard user.
 */
function focusNext(targets: UndoTargets, first: HTMLElement | null, dialog: HTMLElement | null, keyboard: boolean) {
  const take = (el: HTMLElement | null | undefined): boolean => {
    if (!el || !el.isConnected || el === document.body || el.getClientRects().length === 0) return false;
    el.focus({ preventScroll: !keyboard });
    return document.activeElement === el;
  };
  if (take(first)) return;
  for (const selector of [targets.item, ...targets.near, ADD]) {
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (take(el.matches('button, [tabindex]') ? el : el.querySelector<HTMLElement>('button:not(:disabled)'))) return;
    }
  }
  for (const el of dialog?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? []) if (take(el)) return;
}

/** The others of a list, nearest to `index` first (the next one before the previous one). */
export function nearestFirst<T>(list: readonly T[], index: number): T[] {
  return list
    .map((x, i) => ({ x, i }))
    .filter(({ i }) => i !== index)
    .sort((a, b) => Math.abs(a.i - index) - Math.abs(b.i - index) || b.i - a.i)
    .map(({ x }) => x);
}

/**
 * The page's "Restored your unsaved changes." note (RestoredNote, fixed to the bottom right) can sit where this toast
 * does. While both show and would overlap sideways, the toast goes above the note with a gap; where they sit side by
 * side (wide screens) it stays where it is. Returns the toast's `bottom` in px, or null for its normal place.
 */
function useAboveDraftNote(on: boolean): number | null {
  const [lift, setLift] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return;
    const measure = () => {
      const note = document.querySelector<HTMLElement>('[data-testid="draft-restored"]');
      const mine = document.querySelector<HTMLElement>('[data-undo-region]');
      if (!note || !mine || getComputedStyle(note).position !== 'fixed') return setLift(null);
      const n = (note.firstElementChild ?? note).getBoundingClientRect();
      const m = (mine.firstElementChild ?? mine).getBoundingClientRect();
      const sideways = n.left < m.right && m.left < n.right;
      setLift((cur) => {
        if (!sideways) return null;
        const bottom = window.innerHeight - n.top + 12;
        return cur === bottom ? cur : bottom;
      });
    };
    measure();
    const mo = new MutationObserver(measure);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', measure);
    return () => {
      mo.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [on]);
  return lift;
}
