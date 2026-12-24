'use client';

import { useEffect, useRef } from 'react';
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
    <div className={styles.toastRegion} role="status" aria-live="polite" data-overlay-edge="bottom">
      {body}
    </div>,
    document.body,
  );
}
