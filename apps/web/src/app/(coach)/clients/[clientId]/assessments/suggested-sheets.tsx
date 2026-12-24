'use client';

import { useRef, type RefObject } from 'react';
import {
  EVIDENCE_LABELS,
  addChoices,
  doseText,
  regionSideLabel,
  swapChoices,
  type CorrectivePick,
  type ExerciseOption,
  type OptionGroup,
} from '@caltracker/shared';
import { MarkChip } from '@/components/assessment-findings/labels';
import { AdaptiveDialog, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { SECTION_NAMES } from './suggested-groups';
import { OptionCaution } from './suggested-parts';
import styles from './suggested.module.css';

function OptionButton({
  option,
  firstName,
  selected,
  onChoose,
}: {
  option: ExerciseOption;
  firstName: string;
  /** Swap: the current exercise or not (a radio). Add: left out (a "+"). */
  selected?: boolean;
  onChoose: () => void;
}) {
  const meta = [option.evidence ? EVIDENCE_LABELS[option.evidence] : null, option.forLabel].filter(Boolean).join(' · ');
  return (
    <button type="button" className={styles.option} {...(selected === undefined ? {} : { role: 'radio', 'aria-checked': selected })} onClick={onChoose} data-testid="ex-option">
      {selected === undefined ? <span className={styles.plus} aria-hidden="true">+</span> : <span className={styles.radio} aria-hidden="true" />}
      <span className={styles.text}>
        <span className={styles.nameLine}>
          <span className={styles.name} data-ph-safe="">{option.name}</span>
          {option.yours ? <span className={styles.yours} data-ph-safe="">Yours</span> : null}
        </span>
        <span className={styles.meta}>{doseText(option.dose)}</span>
        {meta ? <span className={styles.meta} data-ph-safe="">{meta}</span> : null}
        <OptionCaution option={option} firstName={firstName} className={styles.optionCaution} />
      </span>
    </button>
  );
}

/** "Swap · Hip flexors" with the over / under chip beside it. */
const sheetTitle = (title: string, status: 'over' | 'under') => (
  <>
    <span>{title}</span>
    <MarkChip status={status} />
  </>
);

/** One tap makes the change and closes the sheet. */
function changeAndClose(ref: RefObject<AdaptiveDialogHandle | null>, change: () => void) {
  change();
  void ref.current?.close();
}

/** Swap (Final A): the same muscle's other exercises, and "Remove from workout". */
export function SwapSheet({
  groups,
  picks,
  current,
  firstName,
  onSwap,
  onRemove,
  onClose,
}: {
  groups: readonly OptionGroup[];
  picks: readonly CorrectivePick[];
  current: CorrectivePick;
  firstName: string;
  onSwap: (exerciseId: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const muscle = regionSideLabel(current.muscleId, 'none');
  return (
    <AdaptiveDialog ref={ref} historyId="swap-exercise" className={cx(styles.sheet)} title={sheetTitle(`Swap · ${muscle}`, current.status)} titleSafe onClose={onClose}
      // Pinned under the list, so the list scrolls and the link is always on screen (Luis look 3, M3).
      footer={
        <button type="button" className={styles.textButton} onClick={() => changeAndClose(ref, onRemove)} data-testid="remove-from-workout" data-ph-safe="">
          Remove from workout
        </button>
      }
    >
      <div className={styles.optionList} role="radiogroup" aria-label={`Exercises for ${muscle}`}>
        {swapChoices(groups, picks, current).map((o) => (
          <OptionButton
            key={o.exerciseId}
            option={o}
            firstName={firstName}
            selected={o.exerciseId === current.exerciseId}
            onChoose={() => changeAndClose(ref, () => { if (o.exerciseId !== current.exerciseId) onSwap(o.exerciseId); })}
          />
        ))}
      </div>
    </AdaptiveDialog>
  );
}

/** "+ Add exercise" (Final A): the same sheet with what is not in the workout yet, under the muscle names. */
export function AddSheet({
  groups,
  picks,
  status,
  firstName,
  onAdd,
  onClose,
}: {
  groups: readonly OptionGroup[];
  picks: readonly CorrectivePick[];
  status: 'over' | 'under';
  firstName: string;
  onAdd: (pick: CorrectivePick) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  return (
    <AdaptiveDialog ref={ref} historyId="add-exercise" className={cx(styles.sheet)} title={sheetTitle(`Add · ${SECTION_NAMES[status]}`, status)} titleSafe onClose={onClose}>
      {addChoices(groups, picks, status).map((g) => (
        <section key={g.muscleId} className={styles.optionList}>
          <h3 className={styles.muscleHead} data-ph-safe="">{regionSideLabel(g.muscleId, 'none')}</h3>
          {g.options.map((o) => (
            <OptionButton
              key={o.exerciseId}
              option={o}
              firstName={firstName}
              onChoose={() => changeAndClose(ref, () => onAdd({ muscleId: g.muscleId, status, exerciseId: o.exerciseId }))}
            />
          ))}
        </section>
      ))}
    </AdaptiveDialog>
  );
}
