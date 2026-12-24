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
 * one. `takeFocus`: focus goes to Undo (what was removed from the keyboard; Escape gives it back and closes).
 */
export function UndoToast({ text, onUndo, onDone, undoLabel = 'Undo', inline = false, announced = false, takeFocus = false }: { text: string; onUndo?: (() => void) | undefined; onDone: () => void; undoLabel?: string; inline?: boolean; announced?: boolean; takeFocus?: boolean }) {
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
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        cameFrom.current?.focus();
        onDone();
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

type Notice = { key: number; text: string; undo: (() => string | null) | null; target: string; keyboard: boolean };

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
 * toast's words. `target` finds what came back (a selector), for focus after an Undo from the keyboard.
 * The page renders `announcer` at all times: a live region that appears together with its words is often not read.
 */
export function useUndoNotice(inline: boolean) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [said, setSaid] = useState({ n: 0, text: '' });
  // The same words twice in a row are still a change to read (an invisible space).
  const say = (text: string) => setSaid((s) => ({ n: s.n + 1, text: text === '' ? '' : `${text}${s.n % 2 ? '\u00a0' : ''}` }));
  const dismiss = () => setNotice(null);
  const undo = (n: Notice) => {
    const why = n.undo!();
    const keyboard = usingKeyboard();
    if (why !== null) {
      setNotice({ ...n, key: n.key + 1, text: why, undo: null, keyboard: false });
      return say(why);
    }
    setNotice(null);
    say('Undone.');
    if (keyboard) requestAnimationFrame(() => focusIn(n.target));
  };
  const toast: ReactNode = notice ? (
    <UndoToast key={notice.key} text={notice.text} inline={inline} announced takeFocus={notice.keyboard} onDone={dismiss} onUndo={notice.undo ? () => undo(notice) : undefined} />
  ) : null;
  return {
    show: (text: string, target: string, undoIt: () => string | null) => {
      setNotice((n) => ({ key: (n?.key ?? 0) + 1, text, undo: undoIt, target, keyboard: usingKeyboard() }));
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

/** Focuses the first shown match: itself when it can take focus, else its first button. */
function focusIn(selector: string) {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    if (el.getClientRects().length === 0) continue;
    const to = el.matches('button, [tabindex]') ? el : el.querySelector<HTMLElement>('button:not(:disabled)');
    if (to) return to.focus();
  }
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
