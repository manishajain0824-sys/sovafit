'use client';

import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { IsoDateSchema, quickDays, scheduleDateError } from '@caltracker/shared';
import type { IsoDate } from '@caltracker/shared';
import { calendarAddDomId, calendarItemDomId, focusCalendarItem, type CalendarItem } from '@/components/calendar/calendar-item';
import { formatShortDay } from '@/components/calendar/format';
import { placeMenu } from '@/components/calendar/menu-placement';
import { QuickDayPicker } from '@/components/assign/quick-day-picker';
import { errorMessage, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import { saveLoggedToLibrary, saveToLibrary } from './actions';
import type { CalendarEntry } from './client-calendar';
import styles from '@/components/calendar/calendar.module.css';
import { useBackLayer } from '@/lib/open-layer';

/** Scroll events this soon after the menu opens are the browser settling, not the user scrolling away. */
export const MENU_SCROLL_GRACE_MS = 150;
/** The button moving less than this (px) is not a scroll away. */
export const MENU_SCROLL_TOLERANCE_PX = 4;

/**
 * One item's options. Today's or a missed workout gets `sessionHref` ("Log session"). A done workout gets `logHref`
 * ("View log") and `resultsHref` ("Edit results"), but no `editHref`, no move and no swap. A missed one gets `onMove` with the
 * label "Move to another day" (to today or later).
 */
export function ItemMenu({
  item,
  sessionHref,
  logHref,
  resultsHref,
  editHref,
  onMove,
  moveLabel = 'Move to…',
  onSwap,
  onCopy,
  onSaveToLibrary,
  inLibrary = false,
  onSaveDoneToLibrary,
  onDelete,
  onRemove,
  copyLabel = 'Copy to…',
  watchHref,
  onGiveDay,
  onTakeBack,
  takeBackNote,
  buttonId,
}: {
  item: CalendarItem;
  /** The ⋯ button's DOM id, so focus can come back to it after a dialog it opened (the Last/Next and Today cards). */
  buttonId?: string | undefined;
  /** "Log session": the coach logs this workout with the client (today's, or a missed one). */
  sessionHref?: string | undefined;
  logHref?: string | undefined;
  /** The log with its correction form open. */
  resultsHref?: string | undefined;
  editHref?: string | undefined;
  onMove?: (() => void) | undefined;
  moveLabel?: string;
  /**
   * "Swap…": put a library workout in its place, same day. Only for a planned workout not started, done or swapped by
   * the client (the caller decides).
   */
  onSwap?: (() => void) | undefined;
  /** "Copy to…": the workout as it is, onto another day and/or other clients. */
  onCopy?: (() => void) | undefined;
  /** "Save to Library": its plan as a new library workout. */
  onSaveToLibrary?: (() => void) | undefined;
  /** Still exactly a library workout: "✓ In Library", greyed out, instead of "Save to Library". */
  inLibrary?: boolean;
  /**
   * A done workout's "Save as done to Library": what the client actually did as a new library workout (coach feedback
   * 27b). With it, the plan's item reads "Save plan to Library", so the two are told apart.
   */
  onSaveDoneToLibrary?: (() => void) | undefined;
  /** Not for a workout shared without a day: it has "Take back" instead (onTakeBack). */
  onDelete?: (() => void) | undefined;
  /** "Remove" (red) for a workout the client added to a coming day, in place of Delete. */
  onRemove?: (() => void) | undefined;
  /** "Copy" for a workout shared without a day (it has no day to copy from). */
  copyLabel?: string;
  /** "Watch live": the client's session is going now (first in the menu). */
  watchHref?: string | undefined;
  /** "Give it a day": plan a copy of a workout shared without a day. */
  onGiveDay?: (() => void) | undefined;
  /** "Take back" (red) for a workout shared without a day, in place of Delete. */
  onTakeBack?: (() => void) | undefined;
  /** Greys "Take back" out, with this line under it ("When Anika has finished"): the client is doing it now. */
  takeBackNote?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  // Back (and iOS swipe-back) closes the menu, not the page.
  useBackLayer(open, () => setOpen(false));
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemsRef = useRef<(HTMLElement | null)[]>([]);
  const menuRef = useRef<HTMLUListElement>(null);

  // A card low on the screen opens its menu upward, so the menu isn't hidden below the screen's edge. Measured before
  // the menu is painted; set on the element (not rendered), so later renders keep it.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!open || !button || !menu) return;
    const place = placeMenu(button, menu);
    menu.dataset.placement = place.placement;
    // Fixed (a grid row too short for the menu on either side): on the screen at the button, out of the grid's box.
    menu.style.top = place.placement === 'fixed' ? `${place.top}px` : '';
    menu.style.right = place.placement === 'fixed' ? `${place.right}px` : '';
  }, [open]);

  // A fixed menu would stay put while the page scrolls under it, so a scroll that moves its button closes it. Not
  // every scroll: the browser's own scroll-into-view right after the tap, momentum and the iOS address bar collapsing
  // fire scroll events too, and must not make the menu vanish. So scrolls in the first 150 ms are ignored, and later
  // ones count only when the button has moved from where it was at open.
  useEffect(() => {
    const button = buttonRef.current;
    if (!open || !button || menuRef.current?.dataset.placement !== 'fixed') return;
    const from = button.getBoundingClientRect();
    const openedAt = Date.now();
    const close = () => {
      if (Date.now() - openedAt < MENU_SCROLL_GRACE_MS) return;
      const now = button.getBoundingClientRect();
      if (Math.abs(now.top - from.top) > MENU_SCROLL_TOLERANCE_PX || Math.abs(now.left - from.left) > MENU_SCROLL_TOLERANCE_PX) setOpen(false);
    };
    window.addEventListener('scroll', close, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', close, { capture: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // No scroll: the menu may still be flipping above its button, and it is placed to be on screen.
    itemsRef.current.find((x) => x != null)?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function onMenuKey(e: KeyboardEvent<HTMLUListElement>) {
    const els = itemsRef.current.filter((x): x is HTMLElement => x != null);
    const at = els.indexOf(document.activeElement as HTMLElement);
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
    <div ref={wrapRef}>
      <button
        type="button"
        ref={buttonRef}
        id={buttonId}
        className={styles.menuButton}
        aria-label={`Options for ${item.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open ? (
        <ul
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label={`Options for ${item.name}`}
          className={cx(styles.menu, styles.itemMenu)}
          onKeyDown={onMenuKey}
        >
          {watchHref ? (
            <li role="none">
              <Link
                href={watchHref}
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[10] = el;
                }}
                className={styles.menuItem}
              >
                Watch live
              </Link>
            </li>
          ) : null}
          {sessionHref ? (
            <li role="none">
              <Link
                href={sessionHref}
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[0] = el;
                }}
                className={styles.menuItem}
              >
                Log session
              </Link>
            </li>
          ) : null}
          {logHref ? (
            <li role="none">
              <Link
                href={logHref}
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[1] = el;
                }}
                className={styles.menuItem}
              >
                View log
              </Link>
            </li>
          ) : null}
          {resultsHref ? (
            <li role="none">
              <Link
                href={resultsHref}
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[2] = el;
                }}
                className={styles.menuItem}
              >
                Edit results
              </Link>
            </li>
          ) : null}
          {editHref ? (
            <li role="none">
              <Link
                href={editHref}
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[3] = el;
                }}
                className={styles.menuItem}
              >
                Edit
              </Link>
            </li>
          ) : null}
          {onGiveDay ? (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[11] = el;
                }}
                className={styles.menuItem}
                onClick={() => {
                  setOpen(false);
                  onGiveDay();
                }}
              >
                Give it a day
              </button>
            </li>
          ) : null}
          {onMove ? (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[4] = el;
                }}
                className={styles.menuItem}
                onClick={() => {
                  setOpen(false);
                  onMove();
                }}
              >
                {moveLabel}
              </button>
            </li>
          ) : null}
          {onSwap ? (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[5] = el;
                }}
                className={styles.menuItem}
                data-ph-capture-attribute-label="calendar_swap"
                onClick={() => {
                  setOpen(false);
                  onSwap();
                }}
              >
                Swap…
              </button>
            </li>
          ) : null}
          {onCopy ? (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[6] = el;
                }}
                className={styles.menuItem}
                onClick={() => {
                  setOpen(false);
                  onCopy();
                }}
              >
                {copyLabel}
              </button>
            </li>
          ) : null}
          {onSaveToLibrary ? (
            <li role="none">
              {inLibrary ? (
                // Shown but not usable (still reachable with the arrow keys, so it is read out).
                <button
                  type="button"
                  role="menuitem"
                  aria-disabled="true"
                  ref={(el) => {
                    itemsRef.current[7] = el;
                  }}
                  className={cx(styles.menuItem, styles.menuItemDone)}
                  onClick={(e) => e.preventDefault()}
                >
                  <span aria-hidden="true">✓{"\u00a0"}</span>
                  {onSaveDoneToLibrary ? 'Plan in Library' : 'In Library'}
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  ref={(el) => {
                    itemsRef.current[7] = el;
                  }}
                  className={styles.menuItem}
                  data-ph-capture-attribute-label="calendar_save_to_library"
                  onClick={() => {
                    setOpen(false);
                    onSaveToLibrary();
                  }}
                >
                  {onSaveDoneToLibrary ? 'Save plan to Library' : 'Save to Library'}
                </button>
              )}
            </li>
          ) : null}
          {onSaveDoneToLibrary ? (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[8] = el;
                }}
                className={styles.menuItem}
                data-ph-capture-attribute-label="calendar_save_done_to_library"
                onClick={() => {
                  setOpen(false);
                  onSaveDoneToLibrary();
                }}
              >
                Save as done to Library
              </button>
            </li>
          ) : null}
          {/* Delete (or Take back): set apart by a line, in the error colour (it can't be undone from here). */}
          {onDelete || onTakeBack ? <li role="separator" className={styles.menuSeparator} /> : null}
          {onDelete ? (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[9] = el;
                }}
                className={cx(styles.menuItem, styles.menuItemDanger)}
                onClick={() => {
                  setOpen(false);
                  onDelete();
                }}
              >
                Delete
              </button>
            </li>
          ) : null}
          {/* Alone in the menu it has nothing to be set apart from. */}
          {onRemove && onMove ? <li role="separator" className={styles.menuSeparator} /> : null}
          {onRemove ? (
            <li role="none">
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[13] = el;
                }}
                className={cx(styles.menuItem, styles.menuItemDanger)}
                onClick={() => {
                  setOpen(false);
                  onRemove();
                }}
              >
                Remove
              </button>
            </li>
          ) : null}
          {onTakeBack ? (
            <li role="none">
              {takeBackNote ? (
                // Shown but not usable while the client is doing it (still reachable with the arrow keys, so it is read out).
                <button
                  type="button"
                  role="menuitem"
                  aria-disabled="true"
                  ref={(el) => {
                    itemsRef.current[12] = el;
                  }}
                  className={cx(styles.menuItem, styles.menuItemDone, styles.menuItemStacked)}
                  onClick={(e) => e.preventDefault()}
                >
                  <span>Take back</span>
                  <span className={styles.menuItemNote}>{takeBackNote}</span>
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  ref={(el) => {
                    itemsRef.current[12] = el;
                  }}
                  className={cx(styles.menuItem, styles.menuItemDanger)}
                  onClick={() => {
                    setOpen(false);
                    onTakeBack();
                  }}
                >
                  Take back
                </button>
              )}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

/* ---------- Move to… and Delete ---------- */

export function MoveDialog({
  entry,
  clientName,
  today,
  dayWorkouts = [],
  onMove,
  onClose,
}: {
  entry: CalendarEntry;
  clientName?: string;
  /** The coach's own today, from the browser: single workouts move to today or later. */
  today: IsoDate;
  /** Workouts the calendar knows about, by day: quick days say "free" or how many, and a busy pick says so. */
  dayWorkouts?: readonly { date: IsoDate; name: string; id?: string }[];
  onMove: (date: IsoDate) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const done = useRef(false);
  // The others on each day (not this workout itself).
  const others = dayWorkouts.filter((w) => w.id !== entry.id);
  const workoutsOn = (d: IsoDate) => others.filter((w) => w.date === d).length;
  // Quick days leave out the workout's own day; the first one is picked to start with.
  const [date, setDate] = useState<string>(() => quickDays(today, { exclude: [entry.date] })[0]?.date ?? today);

  // The item remounts on its new day: put focus back on it there.
  useEffect(
    () => () => {
      requestAnimationFrame(() => focusCalendarItem(entry.id));
    },
    [entry.id],
  );

  const parsed = IsoDateSchema.safeParse(date);
  const error = !parsed.success ? 'Pick a date.' : date === entry.date ? 'It is already on this day.' : scheduleDateError(parsed.data, today);
  const already = parsed.success && error === null ? others.filter((w) => w.date === parsed.data).map((w) => w.name) : [];

  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`move-${entry.id}`}
      title={`Move ${entry.name}`}
      subtitle={`${clientName ? `${clientName} · ` : ''}now on ${formatShortDay(entry.date)}`}
      onClose={onClose}
      noKeyboardOnTouch
      footer={
        <>
          <Button variant="secondary" onClick={() => dialogRef.current?.requestClose()}>
            Cancel
          </Button>
          <Button
            disabled={error !== null}
            onClick={() => {
              if (!parsed.success || error !== null || done.current) return;
              done.current = true;
              const to = parsed.data;
              void dialogRef.current?.close().then(() => onMove(to));
            }}
          >
            {parsed.success && error === null ? `Move to ${formatShortDay(parsed.data)}` : 'Move'}
          </Button>
        </>
      }
    >
      <QuickDayPicker
        legend="Move to"
        today={today}
        value={date}
        onChange={setDate}
        exclude={[entry.date]}
        workoutsOn={workoutsOn}
        fieldMin={today}
        error={error}
      />
      {already.length > 0 ? (
        <p className={styles.dialogBody}>
          {formatShortDay(parsed.data!)} already has {already.join(', ')}. Moving there adds this alongside it.
        </p>
      ) : null}
    </AdaptiveDialog>
  );
}

export function DeleteDialog({
  entry,
  clientName,
  onDelete,
  onClose,
}: {
  entry: CalendarEntry;
  clientName: string;
  onDelete: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const bodyId = useId();
  const done = useRef(false);
  // The menu that opened this is gone: back to the item if it is still there, else to its day's "+".
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.getElementById(calendarItemDomId(entry.id))) focusCalendarItem(entry.id);
        else document.getElementById(calendarAddDomId(entry.date))?.focus();
      });
    },
    [entry.id, entry.date],
  );
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`delete-workout-${entry.id}`}
      role="alertdialog"
      describedBy={bodyId}
      title={`Delete ${entry.name}?`}
      onClose={onClose}
      stackFooterOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={() => dialogRef.current?.requestClose()}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (done.current) return;
              done.current = true;
              void dialogRef.current?.close().then(onDelete);
            }}
          >
            Delete workout
          </Button>
        </>
      }
    >
      <p id={bodyId} className={styles.dialogBody}>
        Removes it from {clientName}&apos;s calendar on {formatShortDay(entry.date)}. Your library isn&apos;t changed.
        {entry.logId ? ' The workout they logged stays in Activity.' : ''}
      </p>
    </AdaptiveDialog>
  );
}

/* ---------- Save to Library: a name clash ---------- */

/**
 * "Save to Library" when the Library already has a workout with this name: asks for another, starting from
 * "<name> (<first name>, <day>)". Saving with a name that is still taken says so here.
 */
export function LibraryNameDialog({
  entry,
  suggestion,
  asDone = false,
  onSaved,
  onClose,
}: {
  entry: CalendarEntry;
  suggestion: string;
  /** Saving what was done (saveLoggedToLibrary, from the entry's log) instead of the plan. */
  asDone?: boolean;
  onSaved: (saved: { id: string; name: string }) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const [name, setName] = useState(suggestion);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  // Back to the item's ⋯ button when done (the menu that opened this is gone).
  useEffect(
    () => () => {
      requestAnimationFrame(() => focusCalendarItem(entry.id));
    },
    [entry.id],
  );
  async function save() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const outcome =
        asDone && entry.logId ? await saveLoggedToLibrary({ logId: entry.logId, name }) : await saveToLibrary({ workoutId: entry.id, name });
      if (outcome.ok) {
        const saved = { id: outcome.id, name: outcome.name };
        void dialogRef.current?.close().then(() => onSaved(saved));
        return;
      }
      setError(outcome.code);
    } catch (e) {
      setError(failureCode(e, 'library_save_failed'));
    } finally {
      setPending(false);
    }
  }
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`library-name-${entry.id}`}
      title={asDone ? 'Save as done to Library' : 'Save to Library'}
      titleSafe
      onClose={onClose}
      busy={pending}
      dirty={name !== suggestion}
      footer={
        <>
          <Button variant="secondary" onClick={() => dialogRef.current?.requestClose()} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={() => void save()} pending={pending} disabled={name.trim() === ''} data-ph-capture-attribute-label="calendar_library_name_save">
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <TextField
          label="Name"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          hint={asDone ? `A workout called “${entry.name}” is already in your Library. Name what was done.` : `“${entry.name}” is already in your Library.`}
          hintSafe={false}
          error={error ? { code: error, text: errorMessage(error) } : undefined}
        />
      </form>
    </AdaptiveDialog>
  );
}
