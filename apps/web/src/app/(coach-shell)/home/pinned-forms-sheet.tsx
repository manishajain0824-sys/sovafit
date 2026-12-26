'use client';

import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { movePinTo, pinnedFirst, smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, ErrorText, SearchBox, SearchEmpty } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { cx } from '@/components/ui/cx';
import formStyles from '@/components/forms/forms.module.css';
import type { PinForm } from './pinned-forms';
import styles from './home.module.css';

export type PinNotice = { text: string; undo?: (() => void) | undefined };

/**
 * "Pinned forms on Home" (Edit on Home's Pinned forms card; mockups home-pinned-forms / pinned-forms-edit): search,
 * "Pinned · N" in Home's order with a drag handle (or ↑/↓ on the focused handle, or ⋯ Move up / Move down) and "Other
 * forms". A switch pins or unpins at once (no Save); the footer confirms it, with Undo. A form switched off stays in
 * its place, dimmed, until the search changes or the sheet is opened again, so a mis-tap is easy to put right. A sheet
 * on iPhone, centred on iPad and desktop; ×, Esc, a tap outside, swipe down and Back close it. While searching the
 * handles and ⋯ hide (reordering part of the list would be confusing).
 */
export function PinnedFormsSheet({
  forms,
  pins,
  notice,
  error,
  pending = 0,
  onPin,
  onUnpin,
  onReorder,
  onClose,
}: {
  forms: PinForm[];
  pins: string[];
  notice: PinNotice | null;
  error: ErrorCode | null;
  /** Saves still on their way (data-pending, for tests and the leave warning). */
  pending?: number;
  /** Pin; `at` puts it back in its old place (a dimmed row switched on again). */
  onPin: (id: string, at?: number) => void;
  onUnpin: (id: string) => void;
  onReorder: (ids: string[]) => void;
  onClose: () => void;
}) {
  const hintId = useId();
  const [query, setQueryState] = useState('');
  // Forms switched off here, kept in their place (dimmed) until the search changes: id → place in the list shown.
  const [ghosts, setGhosts] = useState<{ id: string; at: number }[]>([]);
  const setQuery = (q: string) => {
    setQueryState(q);
    setGhosts([]);
  };
  // While a row is dragged, the order it would land in (committed on drop).
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Removes a drag's window listeners; on unmount (closed mid-drag) without saving the half-done order.
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);
  const order = dragOrder ?? pins;
  const { pinned, others: allOthers } = useMemo(() => pinnedFirst(forms, order), [forms, order]);
  const typed = query.trim();
  // The Pinned group as shown: the real pins, with the dimmed switched-off ones back in their places.
  const listed = useMemo(() => {
    const out: { form: PinForm; on: boolean }[] = pinned.map((form) => ({ form, on: true }));
    for (const g of [...ghosts].sort((x, y) => x.at - y.at)) {
      const form = forms.find((f) => f.id === g.id);
      if (form && !order.includes(g.id)) out.splice(Math.min(g.at, out.length), 0, { form, on: false });
    }
    return out;
  }, [pinned, ghosts, forms, order]);
  const ghostIds = new Set(listed.filter((x) => !x.on).map((x) => x.form.id));
  const others = allOthers.filter((f) => !ghostIds.has(f.id));
  const shownPinned = useMemo(() => (typed ? smartFilter(listed, typed, (x) => x.form.name) : listed), [listed, typed]);
  const shownOthers = useMemo(() => (typed ? smartFilter(others, typed, (f) => f.name) : others), [others, typed]);
  const canReorder = !typed && pinned.length > 1;
  const pinnedIds = pinned.map((f) => f.id);

  /** Where the pointer is among the pinned rows: how many other rows have their middle above it. */
  const placeAt = (y: number, id: string) => {
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    return rows.filter((row) => row.dataset.on === 'true' && row.dataset.id !== id && row.getBoundingClientRect().top + row.offsetHeight / 2 < y).length;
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
    const detach = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      stopDrag.current = null;
    };
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      detach();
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
    stopDrag.current?.();
    stopDrag.current = detach;
    setDragging(id);
    setDragOrder(start);
  };

  const moveBy = (id: string, by: -1 | 1) => {
    const at = pinnedIds.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= pinnedIds.length) return;
    setMoved(id);
    onReorder(movePinTo(pinnedIds, id, to));
  };
  const onHandleKey = (id: string) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    moveBy(id, e.key === 'ArrowUp' ? -1 : 1);
  };
  const switchOff = (id: string) => {
    if (!typed) setGhosts((g) => [...g.filter((x) => x.id !== id), { id, at: listed.findIndex((x) => x.form.id === id) }]);
    onUnpin(id);
  };
  /** A dimmed row switched on again goes back to its place among the real pins. */
  const switchOn = (id: string) => {
    const at = listed.findIndex((x) => x.form.id === id);
    if (at >= 0 && ghostIds.has(id)) {
      setGhosts((g) => g.filter((x) => x.id !== id));
      onPin(id, listed.slice(0, at).filter((x) => x.on).length);
    } else onPin(id);
  };

  const movedAt = moved ? pinnedIds.indexOf(moved) : -1;
  const movedName = moved ? forms.find((f) => f.id === moved)?.name : undefined;

  const row = (f: PinForm, on: boolean, inPinned = on) => (
    <li
      key={f.id}
      data-id={f.id}
      data-on={on}
      className={cx(styles.pinRow, dragging === f.id && styles.pinRowLifted, !on && inPinned && styles.pinRowOff)}
      data-testid={inPinned ? 'pinned-sheet-row' : 'other-sheet-row'}
    >
      {on && canReorder ? (
        <button
          type="button"
          className={styles.dragHandle}
          data-no-sheet-pull=""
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
      {on && canReorder ? (
        <MoreMenu
          label={`Move ${f.name}`}
          sheetOnPhone
          items={[
            { label: 'Move up', onSelect: () => moveBy(f.id, -1), unavailable: pinnedIds[0] === f.id },
            { label: 'Move down', onSelect: () => moveBy(f.id, 1), unavailable: pinnedIds.at(-1) === f.id },
          ]}
        />
      ) : null}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={`pin-${f.id}`}
        className={formStyles.switch}
        onClick={() => (on ? switchOff(f.id) : switchOn(f.id))}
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
      <div className={styles.pinBody} data-pending={pending} data-testid="pinned-sheet-body">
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
                {listed.length === 0 ? (
                  <p className={styles.empty}>Nothing pinned yet. Switch a form on below.</p>
                ) : (
                  <ul ref={listRef} className={styles.pinList} aria-label="Pinned forms">
                    {shownPinned.map((x) => row(x.form, x.on, true))}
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
                  {shownOthers.map((f) => row(f, false, false))}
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
