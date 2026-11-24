'use client';

import { useId, useRef } from 'react';
import { missingValuesText } from '@caltracker/shared';
import type { BlankExercise } from '@caltracker/shared';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import styles from './builder.module.css';

/**
 * The question on Save or Assign when exercises have no values at all (board WB2), asked once for all of them:
 * "Wide-Grip Lat Pulldown has no reps or weight · All 3 sets are blank", or "2 exercises have no numbers" with a list.
 */
export function blankExercisesText(blanks: readonly BlankExercise[]): { title: string; body: string | null } {
  const one = blanks.length === 1 ? blanks[0]! : null;
  if (one) {
    return {
      title: `${one.name} has no ${missingValuesText(one.trackingType)}`,
      body: one.sets === 1 ? 'Its set is blank.' : `All ${one.sets} sets are blank.`,
    };
  }
  return { title: `${blanks.length} exercises have no numbers`, body: null };
}

/** The list of blank exercises, when there are several. */
function BlankList({ blanks }: { blanks: readonly BlankExercise[] }) {
  if (blanks.length < 2) return null;
  return (
    <ul className={styles.blankList}>
      {blanks.map((b) => (
        <li key={b.id}>
          <span className={styles.blankName}>{b.name}</span> · {b.sets === 1 ? '1 set' : `${b.sets} sets`}, no {missingValuesText(b.trackingType)}
        </li>
      ))}
    </ul>
  );
}

const PICKS_LABEL = 'Client picks (shows their last time)';

type Choice = 'add' | 'picks' | null;

/**
 * The builder's pop-up (UI rules §5: a bottom sheet on a phone, centred on iPad and desktop, the standard ×). "Add
 * values" (main) closes it so the coach can fill set 1 in; "Client picks" marks the exercises open on purpose and the
 * save goes on. × / Esc / Back cancel: nothing is saved.
 */
export function BlankExercisesDialog({
  blanks,
  onAddValues,
  onClientPicks,
  onCancel,
}: {
  blanks: readonly BlankExercise[];
  onAddValues: () => void;
  onClientPicks: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const choice = useRef<Choice>(null);
  const bodyId = useId();
  const { title, body } = blankExercisesText(blanks);
  const pick = (c: Choice) => {
    choice.current = c;
    void ref.current?.close();
  };
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="blank-exercises"
      role="alertdialog"
      describedBy={bodyId}
      title={title}
      stackFooterOnPhone
      onClose={() => {
        if (choice.current === 'add') onAddValues();
        else if (choice.current === 'picks') onClientPicks();
        else onCancel();
      }}
      footer={
        <>
          <Button variant="secondary" onClick={() => pick('picks')} phSafe data-ph-capture-attribute-label="workout_blank_client_picks">
            {PICKS_LABEL}
          </Button>
          <Button onClick={() => pick('add')} phSafe data-ph-capture-attribute-label="workout_blank_add_values">
            Add values
          </Button>
        </>
      }
    >
      <div id={bodyId}>
        {body ? <p className={styles.blankBody}>{body}</p> : null}
        <BlankList blanks={blanks} />
      </div>
    </AdaptiveDialog>
  );
}

/**
 * The same question inside another pop-up (an Assign dialog, which can't open a second one, UI rules §5): its text
 * and the two buttons, in place of the dialog's own body. "Back" stands in for ×.
 */
export function BlankExercisesPanel({
  blanks,
  onAddValues,
  onClientPicks,
  addValuesLabel = 'Add values',
}: {
  blanks: readonly BlankExercise[];
  onAddValues: () => void;
  onClientPicks: () => void;
  addValuesLabel?: string;
}) {
  const { title, body } = blankExercisesText(blanks);
  return (
    <div className={styles.blankPanel} role="group" aria-label={title} data-testid="blank-exercises-panel">
      <p className={styles.blankTitle}>{title}</p>
      {body ? <p className={styles.blankBody}>{body}</p> : null}
      <BlankList blanks={blanks} />
      <div className={styles.blankActions}>
        <Button variant="secondary" onClick={onClientPicks} phSafe data-ph-capture-attribute-label="assign_blank_client_picks">
          {PICKS_LABEL}
        </Button>
        <Button onClick={onAddValues} phSafe data-ph-capture-attribute-label="assign_blank_add_values">
          {addValuesLabel}
        </Button>
      </div>
    </div>
  );
}
