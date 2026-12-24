'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './forms.module.css';

/**
 * "Sent to Vera · Undo" (board QN5): one at a time, bottom centre, gone after about 5 seconds (UI rules §10). The
 * client's push waits 15 seconds in the database, so an Undo in time means they never hear of it.
 */
export function UndoToast({ text, onUndo, onDone, undoLabel = 'Undo', inline = false }: { text: string; onUndo?: (() => void) | undefined; onDone: () => void; undoLabel?: string; inline?: boolean }) {
  // The latest onDone, so a re-render of the page doesn't restart the 5 seconds.
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    const t = setTimeout(() => done.current(), 5000);
    return () => clearTimeout(t);
  }, [text]);
  const lift = useAboveDraftNote(!inline);
  if (typeof document === 'undefined') return null;
  const body = (
    <div className={styles.toast}>
      <span>{text}</span>
      {onUndo ? (
        <button type="button" className={styles.toastAction} onClick={onUndo} data-ph-capture-attribute-label="form_undo">
          {undoLabel}
        </button>
      ) : null}
    </div>
  );
  // `inline`: drawn where it is placed (the phone's bottom bar draws it above its buttons), not fixed to the corner.
  if (inline) return <div role="status" aria-live="polite">{body}</div>;
  return createPortal(
    <div className={styles.toastRegion} role="status" aria-live="polite" data-overlay-edge="bottom" data-undo-region="" style={lift === null ? undefined : { bottom: lift }}>
      {body}
    </div>,
    document.body,
  );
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
