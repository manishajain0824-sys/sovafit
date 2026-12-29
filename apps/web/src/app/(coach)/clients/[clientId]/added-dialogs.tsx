'use client';

import { useId, useRef } from 'react';
import { formatPlainLongDay } from '@caltracker/shared';
import { formatShortDay } from '@/components/calendar/format';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import calendarStyles from '@/components/calendar/calendar.module.css';
import type { CalendarEntry } from './client-calendar';
import styles from './added-dialogs.module.css';

// The two pop-ups of a workout the client added to a coming day: Open (drawn 24 Dec 2026, part 3) and Remove (the words
// of part 2's "Remove asks first").

/** Its exercises, to read: nothing here can be changed. Move and Remove stay in the card's menu. */
export function AddedWorkoutDialog({ entry, onClose }: { entry: CalendarEntry; onClose: () => void }) {
  return (
    <AdaptiveDialog
      historyId={`added-${entry.id}`}
      title={<span className={styles.title}>{entry.name}</span>}
      subtitle={<span className={styles.subtitle}>{formatShortDay(entry.date)} · Added by client · View only</span>}
      onClose={onClose}
    >
      <ul className={styles.list}>
        {entry.added?.lines.map((line) => (
          <li key={line.key}>
            <b>{line.name}</b>
            <span>{line.sets}</span>
          </li>
        ))}
      </ul>
    </AdaptiveDialog>
  );
}

export function RemoveAddedDialog({ entry, alone, onRemove, onClose }: { entry: CalendarEntry; /** Nothing else is on that day. */ alone: boolean; onRemove: () => void; onClose: () => void }) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const bodyId = useId();
  const done = useRef(false);
  const day = formatPlainLongDay(entry.date).split(' ')[0];
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`remove-added-${entry.id}`}
      role="alertdialog"
      {...(alone ? { describedBy: bodyId } : {})}
      title={`Remove ${entry.name} from ${day}?`}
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
              void dialogRef.current?.close().then(onRemove);
            }}
          >
            Remove
          </Button>
        </>
      }
    >
      {alone ? (
        <p id={bodyId} className={calendarStyles.dialogBody}>
          {day} becomes a rest day again.
        </p>
      ) : null}
    </AdaptiveDialog>
  );
}
