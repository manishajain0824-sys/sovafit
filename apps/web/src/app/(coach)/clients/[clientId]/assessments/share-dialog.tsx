'use client';

import { useId, useRef } from 'react';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import styles from '@/components/calendar/calendar.module.css';

/** The one question before "Share without a day" (drawn 24 Dec 2026, part 1); the words are the drawing's. */
export function ShareWithoutADayDialog({
  assessmentId,
  firstName,
  exercises,
  onShare,
  onClose,
}: {
  assessmentId: string;
  firstName: string;
  /** The workout's exercises, in its order. */
  exercises: readonly string[];
  onShare: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const bodyId = useId();
  const listId = useId();
  const done = useRef(false);
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={`share-without-a-day-${assessmentId}`}
      role="alertdialog"
      describedBy={`${bodyId} ${listId}`}
      title={`Share with ${firstName} without a day?`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={() => dialogRef.current?.requestClose()}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done.current) return;
              done.current = true;
              void dialogRef.current?.close().then(onShare);
            }}
            data-testid="share-confirm"
          >
            Share
          </Button>
        </>
      }
    >
      <p id={bodyId} className={styles.dialogBody}>
        It goes to {firstName}&apos;s phone now. {firstName} can start it any time, and it never counts as missed.
      </p>
      <p id={listId} className={styles.dialogNote} data-ph-safe="">
        {exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'} · {exercises.join(', ')}
      </p>
    </AdaptiveDialog>
  );
}
