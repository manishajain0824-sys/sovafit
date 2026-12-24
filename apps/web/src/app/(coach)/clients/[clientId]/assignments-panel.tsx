'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { IsoDate } from '@caltracker/shared';
import { formatDayMonth, formatShortDay } from '@/components/calendar/format';
import { Button } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { cx } from '@/components/ui/cx';
import { failureMessage } from '@/lib/action-errors';
import { shownProgram } from '@/lib/see-program';
import { unassignProgram } from './actions';
import type { AssignmentSummary } from './client-calendar';
import styles from '@/components/calendar/calendar.module.css';
import pageStyles from './client-page.module.css';
import { openLayer, useBackLayer } from '@/lib/open-layer';

const workoutsText = (n: number) => `${n} ${n === 1 ? 'workout' : 'workouts'}`;
const assignmentText = (a: AssignmentSummary) => `${a.programName} · ${formatDayMonth(a.startDate)} – ${formatDayMonth(a.endDate)}`;

/**
 * The Program button at the start of the Training tab's top row (MJ, 23 Dec 2026): it names the client's program (see
 * shownProgram) and opens the list of programs on the calendar. There each row opens its program, and its own ⋯ has
 * Remove from calendar, which is red and asks first, saying how many upcoming workouts go. On a phone the name takes
 * two lines without the "Program" label; screen readers always hear both. Nothing shows while no program is assigned.
 */
export function ProgramButton({
  assignments,
  today,
  readOnly,
  onMessage,
}: {
  assignments: AssignmentSummary[];
  today: IsoDate;
  readOnly: boolean;
  onMessage: (message: string) => void;
}) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Back (and iOS swipe-back) closes the picker, not the page.
  useBackLayer(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const [removing, setRemoving] = useState<AssignmentSummary | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const shown = shownProgram(assignments, today);
  const closeOnEscape = (e: ReactKeyboardEvent) => {
    // A ⋯ menu inside the list closes itself first and marks its Escape as handled.
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    setOpen(false);
    buttonRef.current?.focus();
  };
  return (
    <>
      {shown ? (
        <div ref={wrapRef} className={cx(pageStyles.program, pageStyles.menuWrap)}>
          <button
            type="button"
            ref={buttonRef}
            className={cx('card-row', pageStyles.programButton)}
            aria-label={`Program: ${shown.programName}`}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((o) => !o)}
            onKeyDown={closeOnEscape}
          >
            <span className={cx('icon-tile', pageStyles.tileIcon)} aria-hidden="true"><BarbellIcon /></span>
            <span className={pageStyles.tileText}>
              <span className="lbl">Program</span>
              <span className={pageStyles.tileValue}>{shown.programName}</span>
            </span>
            <ChevronIcon direction="right" size={18} />
          </button>
          <ul
            id={listId}
            aria-label="Programs on the calendar"
            className={cx(styles.menu, pageStyles.programsPicker)}
            hidden={!open}
            onKeyDown={closeOnEscape}
          >
            {assignments.map((a) => (
              <li key={a.id} className={pageStyles.programRow}>
                {a.programId ? (
                  <Link href={`/programs/${a.programId}`} className={styles.assignmentLink}>
                    <span className={styles.assignmentName}>{assignmentText(a)}</span>
                  </Link>
                ) : (
                  // Its program has been deleted since: nothing to open.
                  <span className={styles.assignmentLink}>
                    <span className={styles.assignmentName}>{assignmentText(a)}</span>
                  </span>
                )}
                {readOnly ? null : <ProgramMenu name={a.programName} onRemove={() => setRemoving(a)} />}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {removing ? (
        <UnassignDialog
          assignment={removing}
          today={today}
          onDone={(removed) => {
            setRemoving(null);
            if (removed !== null) onMessage(`Removed ${workoutsText(removed)}.`);
          }}
          onError={(message) => {
            setRemoving(null);
            onMessage(message);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * "On now" (MJ, 24 Dec 2026): the program (opens the list of programs) and the meal plan (text only). A tile with nothing
 * to show is left out, and the row with it (:empty in client-page.module.css). Days with two meal plans get a tile for
 * each. The row stays mounted while empty: a refresh that takes the last program away must not close an open "Remove from
 * calendar?".
 */
export function OnNow({
  mealPlans,
  ...program
}: Parameters<typeof ProgramButton>[0] & { mealPlans: { name: string; cycleLabel?: string | null | undefined }[] }) {
  return (
    <div className={pageStyles.onNow}>
      <ProgramButton {...program} />
      {mealPlans.map((plan) => (
        <MealPlanTile key={plan.name} name={plan.name} cycleLabel={plan.cycleLabel ?? null} />
      ))}
    </div>
  );
}

function BarbellIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
      <path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10" />
    </svg>
  );
}

function BowlIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
      <path d="M3 12h18a9 9 0 0 1-18 0z" />
      <circle cx="9" cy="8" r="1.4" />
      <circle cx="14" cy="7" r="1.4" />
    </svg>
  );
}

/**
 * The "On now" tile for the meal plan (MJ, 24 Dec 2026): the plan's name and, when it cycles, where in the cycle. Plain
 * text: no chevron and not a link. Nothing shows while the client has no meal plan on these days.
 */
export function MealPlanTile({ name, cycleLabel }: { name: string; cycleLabel: string | null }) {
  const value = cycleLabel ? `${name} · ${cycleLabel}` : name;
  return (
    <div className={cx('card-row', pageStyles.tile)} data-testid="calendar-plan-bar">
      <span className={cx('icon-tile', pageStyles.tileIcon)} aria-hidden="true"><BowlIcon /></span>
      <span className={pageStyles.tileText}>
        <span className="lbl">Meal plan</span>
        <span className={pageStyles.tileValue} title={value}>{value}</span>
      </span>
    </div>
  );
}

/** A program row's "⋯": Remove from calendar, in red. Escape closes and returns focus; a tap outside closes. */
function ProgramMenu({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  // Back (and iOS swipe-back) closes the menu, not the page.
  useBackLayer(open, () => setOpen(false));
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    itemRef.current?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <div ref={wrapRef} className={pageStyles.menuWrap}>
      <button
        type="button"
        ref={buttonRef}
        className={styles.menuButton}
        aria-label={`Options for ${name}`}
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
          role="menu"
          aria-label={`Options for ${name}`}
          className={cx(styles.menu, pageStyles.barMenu)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
              buttonRef.current?.focus();
            } else if (e.key === 'Tab') setOpen(false);
          }}
        >
          <li role="none">
            <button
              type="button"
              role="menuitem"
              ref={itemRef}
              className={cx(styles.menuItem, pageStyles.menuDanger)}
              onClick={() => {
                setOpen(false);
                onRemove();
              }}
            >
              Remove from calendar
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}

function UnassignDialog({
  assignment,
  today,
  onDone,
  onError,
}: {
  assignment: AssignmentSummary;
  today: IsoDate;
  /** `removed` is null when the coach cancelled. */
  onDone: (removed: number | null) => void;
  onError: (message: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const [pending, setPending] = useState(false);
  const upcoming = assignment.dates.filter((d) => d >= today).length;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog) openLayer(dialog);
  }, []);

  async function confirm() {
    if (pending) return;
    setPending(true);
    try {
      // From the coach's own today, as the browser sees it.
      const { removed } = await unassignProgram({ assignmentId: assignment.id, fromDate: today });
      onDone(removed);
    } catch (e) {
      onError(failureMessage(e, "Couldn't remove the program. Please try again."));
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
      onClose={() => onDone(null)}
    >
      <h2 id={titleId} className={styles.dialogTitle}>Remove {assignment.programName} from the calendar?</h2>
      <p id={bodyId} className={styles.dialogBody}>
        Removes {upcoming} upcoming {upcoming === 1 ? 'workout' : 'workouts'} from {formatShortDay(today)}. Past workouts
        stay.
      </p>
      <div className={styles.dialogActions}>
        <Button variant="secondary" onClick={() => dialogRef.current?.close()} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={() => void confirm()} pending={pending}>
          {pending ? 'Removing…' : 'Remove'}
        </Button>
      </div>
    </dialog>
  );
}
