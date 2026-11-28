'use client';

import Link from 'next/link';
import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { movePinTo, pinnedFirst, smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, ErrorText, SearchBox, SearchEmpty } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import formStyles from '@/components/forms/forms.module.css';
import type { PinForm } from './pinned-forms';
import styles from './home.module.css';

export type PinNotice = { text: string; undo?: (() => void) | undefined };

/**
 * "Pinned forms on Home" (Edit on Home's Pinned forms card; mockups home-pinned-forms / pinned-forms-edit): search,
 * "Pinned · N" in Home's order with a drag handle (or ↑/↓ on the focused handle) and "Other forms". A switch pins or
 * unpins at once (no Save); the footer confirms it, with Undo. A sheet on iPhone, centred on iPad and desktop; ×,
 * Esc, a tap outside, swipe down and Back close it. While searching the handles hide (reordering part of the list
 * would be confusing).
 */
export function PinnedFormsSheet({
  forms,
  pins,
  notice,
  error,
  onPin,
  onUnpin,
  onReorder,
  onClose,
}: {
  forms: PinForm[];
  pins: string[];
  notice: PinNotice | null;
  error: ErrorCode | null;
  onPin: (id: string) => void;
  onUnpin: (id: string) => void;
  onReorder: (ids: string[]) => void;
  onClose: () => void;
}) {
  const hintId = useId();
  const [query, setQuery] = useState('');
  // While a row is dragged, the order it would land in (committed on drop).
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const order = dragOrder ?? pins;
  const { pinned, others } = useMemo(() => pinnedFirst(forms, order), [forms, order]);
  const typed = query.trim();
  const shownPinned = useMemo(() => (typed ? smartFilter(pinned, typed, (f) => f.name) : pinned), [pinned, typed]);
  const shownOthers = useMemo(() => (typed ? smartFilter(others, typed, (f) => f.name) : others), [others, typed]);
  const canReorder = !typed && pinned.length > 1;
  const pinnedIds = pinned.map((f) => f.id);

  /** Where the pointer is among the pinned rows: how many other rows have their middle above it. */
  const placeAt = (y: number, id: string) => {
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    return rows.filter((row) => row.dataset.id !== id && row.getBoundingClientRect().top + row.offsetHeight / 2 < y).length;
  };

  const onHandleDown = (id: string) => (e: PointerEvent<HTMLButtonElement>) => {
    if (!canReorder || e.button !== 0) return;
    e.preventDefault();
    const start = pinnedIds;
    let current = start;
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const next = movePinTo(current, id, placeAt(ev.clientY, id));
      if (next.join() !== current.join()) {
        current = next;
        setDragOrder(next);
      }
    };
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDragging(null);
      setDragOrder(null);
      if (current.join() !== start.join()) {
        setMoved(id);
        onReorder(current);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    setDragging(id);
    setDragOrder(start);
  };

  const onHandleKey = (id: string) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const at = pinnedIds.indexOf(id);
    const to = at + (e.key === 'ArrowUp' ? -1 : 1);
    if (at < 0 || to < 0 || to >= pinnedIds.length) return;
    setMoved(id);
    onReorder(movePinTo(pinnedIds, id, to));
  };

  const movedAt = moved ? pinnedIds.indexOf(moved) : -1;
  const movedName = moved ? forms.find((f) => f.id === moved)?.name : undefined;

  const row = (f: PinForm, on: boolean) => (
    <li key={f.id} data-id={f.id} className={cx(styles.pinRow, dragging === f.id && styles.pinRowLifted)} data-testid={on ? 'pinned-sheet-row' : 'other-sheet-row'}>
      {on && canReorder ? (
        <button
          type="button"
          className={styles.dragHandle}
          aria-label={`Reorder ${f.name}`}
          aria-describedby={hintId}
          onPointerDown={onHandleDown(f.id)}
          onKeyDown={onHandleKey(f.id)}
        >
          <DragIcon />
        </button>
      ) : (
        <span className={styles.dragSpace} aria-hidden="true" />
      )}
      <span className={styles.who}>
        <span id={`pin-${f.id}`} className={styles.pinName}>
          {f.name}
        </span>
        <span className={styles.sub} data-ph-safe="">
          {f.outline ?? "Can't open this form"}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={`pin-${f.id}`}
        className={formStyles.switch}
        onClick={() => (on ? onUnpin(f.id) : onPin(f.id))}
      >
        <span className={formStyles.srOnly}>{on ? 'Pinned' : 'Not pinned'}</span>
      </button>
    </li>
  );

  return (
    <AdaptiveDialog
      historyId="pinned-forms"
      title="Pinned forms on Home"
      titleSafe
      subtitle="Pin the forms you fill in during sessions. They appear on Home in this order."
      onClose={onClose}
      noKeyboardOnTouch
      footer={
        <p className={styles.pinStatus} role="status" aria-live="polite">
          {notice ? (
            <span className={styles.pinNotice}>
              <span>{notice.text}</span>
              {notice.undo ? (
                <button type="button" className={styles.pinUndo} onClick={notice.undo}>
                  Undo
                </button>
              ) : null}
            </span>
          ) : movedName && movedAt >= 0 ? (
            `${movedName}: place ${movedAt + 1} of ${pinnedIds.length}`
          ) : (
            'Changes save straight away.'
          )}
        </p>
      }
    >
      <div className={styles.pinBody}>
        <p id={hintId} className={styles.srOnly}>
          Drag to reorder, or press the up and down arrow keys.
        </p>
        {forms.length === 0 ? (
          <p className={styles.empty}>
            No forms yet. <Link href="/assessments/forms" className="tap-inline">Make one in Assessments › Forms</Link>
          </p>
        ) : (
          <>
            <SearchBox value={query} onChange={setQuery} label="Search forms" placeholder="Search forms" />
            {typed && shownPinned.length === 0 && shownOthers.length === 0 ? <SearchEmpty things="forms" query={query} onClear={() => setQuery('')} /> : null}
            {shownPinned.length > 0 || !typed ? (
              <section aria-labelledby="pinned-group" className={styles.pinGroup}>
                <h3 id="pinned-group" className={styles.pinGroupTitle}>{`Pinned · ${pinned.length}`}</h3>
                {pinned.length === 0 ? (
                  <p className={styles.empty}>Nothing pinned yet. Switch a form on below.</p>
                ) : (
                  <ul ref={listRef} className={styles.pinList} aria-label="Pinned forms">
                    {shownPinned.map((f) => row(f, true))}
                  </ul>
                )}
              </section>
            ) : null}
            {shownOthers.length > 0 ? (
              <section aria-labelledby="other-group" className={styles.pinGroup}>
                <h3 id="other-group" className={styles.pinGroupTitle}>
                  Other forms
                </h3>
                <ul className={styles.pinList} aria-label="Other forms">
                  {shownOthers.map((f) => row(f, false))}
                </ul>
              </section>
            ) : null}
          </>
        )}
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}

function DragIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M5 8h14M5 12h14M5 16h14" />
    </svg>
  );
}
