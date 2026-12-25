'use client';

import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';
import type { UntickedRow } from '@caltracker/shared';
import { Button } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { useSheetPull } from '@/components/ui/sheet-pull';
import styles from './session.module.css';
import { openLayer } from '@/lib/open-layer';

const sets = (n: number) => `${n} ${n === 1 ? 'set' : 'sets'}`;

/** Below this width the sheet is a bottom sheet (matches session.module.css). */
const PHONE = '(max-width: 599.98px)';
const isPhone = () => window.matchMedia(PHONE).matches;

/**
 * A modal sheet: slides up from the bottom on a phone, a centred box on wider screens. Escape, a tap on the dimmed page
 * or (on a phone, by touch) pulling it down = Keep logging. A tap inside it never closes it. While `busy` (saving) it
 * stays put.
 */
function LoggerSheet({ title, onClose, busy = false, children }: { title: string; onClose: () => void; busy?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog) openLayer(dialog);
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  useSheetPull(ref, {
    isSheet: isPhone,
    canPull: useCallback(() => !busyRef.current, []),
    onPull: useCallback(() => ref.current?.close(), []),
  });
  // A tap on the dimmed page closes it; one that starts or ends on the sheet itself (even on its empty edges) never does.
  const pressedOutside = useRef(false);
  const outside = (e: { clientX: number; clientY: number }) => {
    const box = ref.current?.getBoundingClientRect();
    return !!box && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom);
  };
  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget && outside(e);
      }}
      onClick={(e) => {
        if (pressedOutside.current && e.target === e.currentTarget && outside(e)) e.currentTarget.close();
        pressedOutside.current = false;
      }}
    >
      <span aria-hidden="true" className={styles.grab} data-sheet-grab="" />
      <h2 id={titleId} className={styles.sheetTitle}>
        {title}
      </h2>
      {children}
    </dialog>
  );
}

/**
 * Finish with sets left open: says how many and which exercises, then Mark all done and finish (the main one),
 * Finish anyway (only the ticked sets count), or Keep logging.
 */
export function UntickedSheet({
  open,
  done,
  rows,
  clientName,
  onMarkAllAndFinish,
  onFinishAnyway,
  onKeepLogging,
  busy = false,
}: {
  open: number;
  done: number;
  rows: readonly UntickedRow[];
  clientName: string;
  onMarkAllAndFinish: () => void;
  onFinishAnyway: () => void;
  onKeepLogging: () => void;
  /** Finishing is saving: the sheet cannot be pulled away. */
  busy?: boolean;
}) {
  const unpicked = rows.some((r) => r.needsPick);
  return (
    <LoggerSheet title={`${sets(open)} ${open === 1 ? "isn't" : "aren't"} ticked`} onClose={onKeepLogging} busy={busy}>
      <ul className={styles.untickedList} aria-label="Exercises with sets not ticked">
        {rows.map((r) => (
          <li key={r.key} className={styles.untickedRow}>
            <span className={styles.untickedName}>{r.name}</span>
            <span className={styles.caption}>{r.needsPick ? 'Not picked yet' : `${r.done} of ${r.total} ticked`}</span>
          </li>
        ))}
      </ul>
      <p className={styles.caption}>
        Sets that aren&apos;t ticked are left out of {clientName}&apos;s history and totals.
        {unpicked ? ' Pick-one groups with no pick stay empty.' : ''}
      </p>
      <div className={styles.sheetActions}>
        <Button className={styles.sheetButton} onClick={onMarkAllAndFinish} data-ph-safe="">
          Mark all done and finish
        </Button>
        {done > 0 ? (
          <Button variant="secondary" className={styles.sheetButton} onClick={onFinishAnyway} data-ph-safe="">
            Finish anyway ({sets(done)})
          </Button>
        ) : null}
        <button type="button" className={styles.textButton} onClick={onKeepLogging} data-ph-safe="">
          Keep logging
        </button>
      </div>
    </LoggerSheet>
  );
}

/** Cancel session…: "Discard this session?" with what goes, then Discard session (red) or Keep logging. */
export function DiscardSheet({
  done,
  earlierSets,
  workoutName,
  clientName,
  onDiscard,
  onKeepLogging,
}: {
  done: number;
  /** Sets ticked before this page opened (after a take over, the ones the client logged on their phone). */
  earlierSets: number;
  workoutName: string;
  clientName: string;
  onDiscard: () => void;
  onKeepLogging: () => void;
}) {
  return (
    <LoggerSheet title="Discard this session?" onClose={onKeepLogging}>
      <p className={styles.sheetBody}>
        {done > 0 ? `The ${sets(done)} ticked and the notes are deleted` : 'The notes are deleted'}
        {earlierSets > 0 ? `, including the ${sets(earlierSets)} ${clientName} logged on their phone before you took over` : ''}.{' '}
        {workoutName} goes back to &ldquo;Not started&rdquo; on {clientName}&apos;s calendar.
      </p>
      <div className={styles.sheetActions}>
        <Button className={cx(styles.sheetButton, styles.dangerButton)} onClick={onDiscard} data-ph-safe="">
          Discard session
        </Button>
        <Button variant="secondary" className={styles.sheetButton} onClick={onKeepLogging} data-ph-safe="">
          Keep logging
        </Button>
      </div>
    </LoggerSheet>
  );
}

/** ··· → Remove exercise on an added exercise: "Remove Cable Fly?", then Remove (red) or Keep it. */
export function RemoveExerciseSheet({ name, ticked, onRemove, onKeep }: { name: string; ticked: number; onRemove: () => void; onKeep: () => void }) {
  return (
    <LoggerSheet title={`Remove ${name}?`} onClose={onKeep}>
      <p className={styles.sheetBody}>
        {ticked > 0 ? `Its ${sets(ticked)} ticked are removed from this session.` : 'It is removed from this session.'} The plan doesn&apos;t change.
      </p>
      <div className={styles.sheetActions}>
        <Button className={cx(styles.sheetButton, styles.dangerButton)} onClick={onRemove} data-ph-safe="">
          Remove exercise
        </Button>
        <Button variant="secondary" className={styles.sheetButton} onClick={onKeep} data-ph-safe="">
          Keep it
        </Button>
      </div>
    </LoggerSheet>
  );
}
