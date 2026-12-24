'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { IsoDateSchema, quickDays, scheduleDateError } from '@caltracker/shared';
import type { IsoDate } from '@caltracker/shared';
import { QuickDayPicker } from '@/components/assign/quick-day-picker';
import { formatShortDay } from '@/components/calendar/format';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import styles from '@/components/calendar/calendar.module.css';

// The two dialogs of a workout shared without a day ("Without a day" box on the Training page): Give it a day (drawn
// 24 Dec 2026, part 3b) and Take back. The words are the drawing's.

/** "Fri 25", with the month ("Fri 1 Jan") only when it isn't today's. */
export function dayWithoutMonth(day: IsoDate, today: IsoDate): string {
  const parts = formatShortDay(day).split(' ');
  return parts.slice(0, day.slice(0, 7) === today.slice(0, 7) ? 2 : 3).join(' ');
}

export function GiveDayDialog({
  itemId,
  name,
  clientName,
  firstName,
  today,
  dayWorkouts,
  onGive,
  onClose,
  returnFocusId,
}: {
  itemId: string;
  name: string;
  clientName: string;
  firstName: string;
  today: IsoDate;
  /** Every workout the calendar knows by day, so quick days say "free" or how many. */
  dayWorkouts: readonly { date: IsoDate; name: string; id?: string }[];
  onGive: (date: IsoDate, newId: string) => void;
  onClose: () => void;
  /** The ⋯ button to focus again afterwards. */
  returnFocusId: string;
}) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const done = useRef(false);
  // One id per dialog: a double click or a retry repeats it and the database plans the copy only once.
  const newId = useRef(crypto.randomUUID());
  const workoutsOn = (d: IsoDate) => dayWorkouts.filter((w) => w.date === d).length;
  const [date, setDate] = useState<string>(() => quickDays(today, { workoutsOn })[1]?.date ?? today);
  useEffect(
    () => () => {
      requestAnimationFrame(() => document.getElementById(returnFocusId)?.focus());
    },
    [returnFocusId],
  );
  const parsed = IsoDateSchema.safeParse(date);
  const error = !parsed.success ? 'Pick a date.' : scheduleDateError(parsed.data, today);
  const ok = parsed.success && error === null;
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`give-day-${itemId}`}
      title={`Give ${name} a day`}
      subtitle={`${clientName} · in the “Any time” list`}
      onClose={onClose}
      noKeyboardOnTouch
      footer={
        <>
          <Button variant="secondary" onClick={() => dialogRef.current?.requestClose()}>
            Cancel
          </Button>
          <Button
            disabled={!ok}
            onClick={() => {
              if (!parsed.success || error !== null || done.current) return;
              done.current = true;
              const to = parsed.data;
              void dialogRef.current?.close().then(() => onGive(to, newId.current));
            }}
          >
            {ok ? `Plan for ${dayWithoutMonth(parsed.data, today)}` : 'Plan'}
          </Button>
        </>
      }
    >
      <QuickDayPicker legend="Which day" today={today} value={date} onChange={setDate} workoutsOn={workoutsOn} fieldMin={today} error={error} />
      {ok ? (
        <>
          <p className={styles.dialogBody}>
            {name} is planned for {dayWithoutMonth(parsed.data, today)} and stays in {firstName}&apos;s “Any time” list too.
          </p>
          <p className={styles.dialogNote}>The planned one counts as missed if {firstName} doesn&apos;t do it.</p>
        </>
      ) : null}
    </AdaptiveDialog>
  );
}

export function TakeBackDialog({
  itemId,
  name,
  firstName,
  times,
  onTakeBack,
  onClose,
  returnFocusId,
}: {
  itemId: string;
  name: string;
  firstName: string;
  /** Finished sessions of it: they stay in the client's history. */
  times: number;
  onTakeBack: () => void;
  onClose: () => void;
  returnFocusId: string;
}) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const bodyId = useId();
  const done = useRef(false);
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        // The row is gone once taken back: the next ⋯ on the page, else nothing.
        (document.getElementById(returnFocusId) ?? document.querySelector<HTMLElement>('[data-without-a-day] button[aria-haspopup="menu"]'))?.focus();
      });
    },
    [returnFocusId],
  );
  const kept = times === 0 ? '' : times === 1 ? ` The time ${firstName} did it stays in their history.` : ` The ${times} times ${firstName} did it stay in their history.`;
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`take-back-${itemId}`}
      role="alertdialog"
      describedBy={bodyId}
      title={`Take back ${name}?`}
      onClose={onClose}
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
              void dialogRef.current?.close().then(onTakeBack);
            }}
          >
            Take back
          </Button>
        </>
      }
    >
      <p id={bodyId} className={styles.dialogBody}>
        It leaves {firstName}&apos;s “Any time” list, so {firstName} can&apos;t start it again.{kept}
      </p>
    </AdaptiveDialog>
  );
}
