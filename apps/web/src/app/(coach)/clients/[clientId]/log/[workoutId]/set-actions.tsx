'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import type { LogSetDoc } from '@caltracker/shared';
import { Button } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import styles from './session.module.css';

/**
 * The session logger's set actions (approved logger board, 2026-11-28): "↓ Drop set" beside "+ Add set" with the line
 * saying where the drop goes, swipe left on a row for a red Delete (touch screens), and the Undo toast that replaces
 * "Are you sure?".
 */

/** Touch screens (iPad, phone): rows swipe. Decided by the pointer, never the width (UI rules §1.3). */
const COARSE = '(hover: none) and (pointer: coarse)';

/** Focuses a new drop set's reps box (else its first box) once it is on screen. */
export function useFocusNewDrop<T extends HTMLElement>(sets: readonly LogSetDoc[]) {
  const pending = useRef<string | null>(null);
  const root = useRef<T>(null);
  useEffect(() => {
    const id = pending.current;
    if (!id || !sets.some((s) => s.id === id)) return;
    pending.current = null;
    const box =
      root.current?.querySelector<HTMLInputElement>(`[data-focus-key="${id}:reps"]`) ??
      root.current?.querySelector<HTMLInputElement>(`[data-focus-key^="${id}:"]`);
    box?.focus();
    box?.select();
  }, [sets]);
  return { root, focusNext: (id: string) => (pending.current = id) };
}

export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(COARSE);
    const apply = () => setCoarse(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);
  return coarse;
}

/** How far a finger moves sideways before the row opens (or springs back), in px. */
const SWIPE_OPEN = 40;

/**
 * Swipe left on a row to show its red Delete; swipe right (or tap Delete) to close. A row that can't be deleted
 * springs back. Only a finger or pen swipes: a mouse uses the row's ··· menu.
 */
export function useSwipeRow(enabled: boolean, canDelete: boolean) {
  const [open, setOpen] = useState(false);
  const [spring, setSpring] = useState(false);
  const start = useRef<{ x: number; y: number; id: number; decided: boolean } | null>(null);
  useEffect(() => {
    if (!spring) return;
    const t = setTimeout(() => setSpring(false), 320);
    return () => clearTimeout(t);
  }, [spring]);
  const bind = enabled
    ? {
        // A set row's own swipe (delete) wins over the logger's swipe between exercises (swipePath).
        'data-no-swipe': '',
        onPointerDown: (e: ReactPointerEvent) => {
          if (e.pointerType === 'mouse') return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, decided: false };
        },
        onPointerMove: (e: ReactPointerEvent) => {
          const s = start.current;
          if (!s || s.id !== e.pointerId || s.decided) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
            start.current = null; // a scroll, not a swipe
            return;
          }
          if (dx <= -SWIPE_OPEN) {
            s.decided = true;
            if (canDelete) setOpen(true);
            else setSpring(true);
          } else if (dx >= SWIPE_OPEN) {
            s.decided = true;
            setOpen(false);
          }
        },
        onPointerUp: () => {
          start.current = null;
        },
        onPointerCancel: () => {
          start.current = null;
        },
      }
    : {};
  return { open: open && enabled && canDelete, spring, close: () => setOpen(false), bind };
}

/** The red "Delete set" a swiped row shows at its end. */
export function SwipeDelete({ label, detail, onDelete }: { label: string; detail?: string; onDelete: () => void }) {
  return (
    <button type="button" className={styles.swipeDelete} onClick={onDelete} aria-label={detail ? `${label}: ${detail}` : label}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" />
      </svg>
      <span>{label}</span>
    </button>
  );
}

/**
 * "↓ Drop set" and "+ Add set" (or "+ Add round") side by side, and the line under them saying where the drop goes
 * or why it can't be added. Disabled = the same button dimmed, still focusable (aria-disabled), its reason linked.
 */
export function DropControls({
  hintId,
  hint,
  canDrop,
  onDrop,
  addLabel,
  onAdd,
  noDrop = false,
}: {
  hintId: string;
  hint: string;
  canDrop: boolean;
  onDrop: () => void;
  addLabel: string;
  onAdd: () => void;
  /** A cardio exercise: no "↓ Drop set" (a session has intervals, never drops) and no drop line. */
  noDrop?: boolean;
}) {
  return (
    <div className={styles.dropControls}>
      <div className={styles.rowActions}>
        {noDrop ? null : (
        <Button
          variant="secondary"
          className={cx(styles.big, styles.dropButton)}
          disabled={!canDrop}
          aria-describedby={hintId}
          onClick={onDrop}
          data-ph-capture-attribute-label="session_drop_set"
        >
          ↓ Drop set
        </Button>
        )}
        <Button variant="secondary" className={styles.big} onClick={onAdd}>
          {addLabel}
        </Button>
      </div>
      {noDrop ? null : (
        <p id={hintId} className={styles.caption} data-testid="drop-hint">
          {hint}
        </p>
      )}
    </div>
  );
}

/** How long the Undo toast stays (approved board: ~8 s), and how long after a pointer or focus leaves it. */
const UNDO_MS = 8000;
const UNDO_AFTER_LEAVE_MS = 3000;

/**
 * "Set 2 deleted · 140 lb × 6 · Undo", shown on its own line in the Finish bar (so it never covers the page or a
 * button). Stays about 8 s, and while the pointer is over it or it has focus (then 3 s more). A newer delete replaces
 * it (the caller gives it a new key). Not a live region itself: the page keeps one permanent role=status line that
 * reads the same text (UndoAnnouncer), because a region that appears with its text is often not announced.
 */
export function SetUndoToast({ text, onUndo, onDone, undoRef }: { text: string; onUndo: (() => void) | null; onDone: () => void; undoRef?: Ref<HTMLButtonElement> }) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  const [held, setHeld] = useState(false);
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (held) return;
    const t = setTimeout(() => done.current(), left ? UNDO_AFTER_LEAVE_MS : UNDO_MS);
    return () => clearTimeout(t);
  }, [held, left]);
  const hold = () => setHeld(true);
  const release = () => {
    setHeld(false);
    setLeft(true);
  };
  return (
    <div
      className={styles.toast}
      data-testid="undo-toast"
      onPointerEnter={hold}
      onPointerLeave={release}
      onFocus={hold}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) release();
      }}
    >
      <span>{text}</span>
      {onUndo ? (
        <button type="button" ref={undoRef} className={styles.toastAction} onClick={onUndo} data-ph-capture-attribute-label="session_undo_delete">
          Undo
        </button>
      ) : null}
    </div>
  );
}

/** The one permanent polite live region for the Undo toast's words: only its text changes. */
export function UndoAnnouncer({ text }: { text: string }) {
  return (
    <p role="status" aria-live="polite" className={styles.srOnly} data-testid="undo-announcer">
      {text}
    </p>
  );
}
