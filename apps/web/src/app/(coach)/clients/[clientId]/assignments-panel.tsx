'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import type { IsoDate } from '@caltracker/shared';
import { formatDayMonth, formatShortDay } from '@/components/calendar/format';
import { Button, ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { failureMessage } from '@/lib/action-errors';
import { seeProgramTarget } from '@/lib/see-program';
import { unassignProgram } from './actions';
import type { AssignmentSummary } from './client-calendar';
import styles from '@/components/calendar/calendar.module.css';
import pageStyles from './client-page.module.css';
import { openLayer, useBackLayer } from '@/lib/open-layer';

const workoutsText = (n: number) => `${n} ${n === 1 ? 'workout' : 'workouts'}`;
const assignmentText = (a: AssignmentSummary) => `${a.programName} · ${formatDayMonth(a.startDate)} – ${formatDayMonth(a.endDate)}`;

/**
 * "See program", beside Assign program at the top of the Training tab (#41; it replaced the wide "1 program on the
 * calendar ›" row). One program: the button opens it, and a small ⋯ beside it has Remove from calendar. More than one
 * (or one whose program was deleted since): a short picker, each row opening its program, with its own ⋯. Remove from
 * calendar is red and asks first, saying how many upcoming workouts go. Nothing shows while no program is assigned.
 */
export function SeeProgram({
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
  const target = seeProgramTarget(assignments);
  const [only] = assignments;
  return (
    <>
      {target.kind === 'link' && only ? (
        <div className={pageStyles.seeProgram}>
          <ButtonLink href={target.href} variant="secondary" size="compact" aria-label={`See program: ${only.programName}`}>
            See program
          </ButtonLink>
          {readOnly ? null : <ProgramMenu name={only.programName} onRemove={() => setRemoving(only)} />}
        </div>
      ) : target.kind === 'pick' ? (
        <div ref={wrapRef} className={cx(pageStyles.seeProgram, pageStyles.menuWrap)}>
          <Button
            variant="secondary"
            size="compact"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((o) => !o)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
            }}
          >
            See program
          </Button>
          <ul
            id={listId}
            aria-label="Programs on the calendar"
            className={cx(styles.menu, pageStyles.programsPicker)}
            hidden={!open}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
            }}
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
