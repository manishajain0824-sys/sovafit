'use client';

import { useRef, useState } from 'react';
import { PLAN_DAY_WORDS, groupNumber } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, TextField, type AdaptiveDialogHandle, type FieldError } from '@/components/ui';
import type { ErrorCode } from '@caltracker/shared';
import { goalEdit, goalSavedLine, targetsInput, intakeWords, type CalorieFigures } from '@/lib/client-calories';
import { saveTargets } from '../../clients/[clientId]/food-tab/actions';
import styles from './plans.module.css';

const APOS = '’';

/**
 * "Edit calories" (Version 24, frames 4, 4b, 17a, 17b): the goal only. The Weekly plan row is display only (Luis, answer 6).
 * Save changes the client's goal (set_nutrition_targets, her grams stay); the plan page then recalculates every day.
 */
export function EditCaloriesDrawer({ clientId, firstName, goal, protein, carbs, fat, figures, figuresFailed = null, weekly, onSaved, onClose }: {
  clientId: string;
  firstName: string;
  goal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  /** Undefined while loading; null = loaded, nothing on file. */
  figures: CalorieFigures | null | undefined;
  /** The load failed: say so, never "No BMR on file". */
  figuresFailed?: ErrorCode | null;
  /** Read only: "Linear" or "Zigzag", and the caption under it ("Higher days Sat + Sun"). */
  weekly: { pattern: string; caption: string | null };
  onSaved: (kcal: number, note: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [text, setText] = useState(goal === null ? '' : groupNumber(goal));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const { kcal, dirty, canSave } = goalEdit(text, goal);
  const words = kcal !== null && figures ? intakeWords(kcal, figures) : null;
  const save = async () => {
    if (kcal === null) return;
    setPending(true);
    const out = await saveTargets(clientId, targetsInput(kcal, { protein, carbs, fat }));
    setPending(false);
    if (!out.ok) return setError({ code: out.code });
    onSaved(kcal, goalSavedLine(kcal));
    void ref.current?.close();
  };
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="meal-plan-calories"
      title="Edit calories"
      subtitle={`${firstName}${APOS}s calories`}
      onClose={onClose}
      dirty={dirty}
      discardText="Your goal edit has not been saved."
      busy={pending}
      footer={<Button onClick={() => void save()} pending={pending} disabled={!canSave} disabledReason={kcal === null ? 'Enter a goal' : 'Change the goal first'} phSafe data-testid="goal-save">Save</Button>}
    >
      {figuresFailed !== null ? (
        <div className={styles.bmrBlock} data-testid="bmr-failed"><ErrorText code={figuresFailed} /></div>
      ) : figures === undefined ? null : figures && figures.bmr !== null ? (
        <div className={styles.bmrBlock} data-testid="bmr-block">
          <div className={styles.trio}>
            <div><span className={styles.label}>BMR</span><span className={styles.num}>{groupNumber(figures.bmr)}</span></div>
            <div><span className={styles.label}>Maintenance</span><span className={styles.num}>{figures.maintenance === null ? '—' : groupNumber(figures.maintenance)}</span></div>
            <div><span className={styles.label}>Goal</span><span className={styles.num}>{kcal === null ? '—' : groupNumber(kcal)}{words?.chip ? <span className={styles.dchip}>{words.chip}</span> : null}</span></div>
          </div>
          {words ? (
            <p className={styles.hint} data-testid="at-this-intake"><span className={styles.label}>At this intake</span> <b>{words.weekly}</b>{words.fourWeeks ? ` · ${words.fourWeeks}` : ''}</p>
          ) : null}
          {words?.warnings.map((w) => <p key={w} className={styles.hint} data-testid="intake-warning">{w}</p>)}
        </div>
      ) : (
        <div className={styles.bmrBlock} data-testid="no-bmr">
          <h3 className={styles.ctitle}>No BMR on file</h3>
          <p className={styles.hint}>No resting energy yet. Add a weigh-in, an InBody scan, or a calculation with height and age (sex too).</p>
        </div>
      )}
      <TextField label="Goal (kcal)" inputMode="numeric" value={text} onChange={(e) => { setError(null); setText(e.target.value); }} data-testid="goal-input" autoComplete="off" />
      <div className={styles.field}>
        <span className={styles.label}>Weekly plan</span>
        <span data-testid="weekly-readonly">{weekly.pattern}</span>
        {weekly.caption ? <span className={styles.hint}>{weekly.caption}</span> : null}
      </div>
      {dirty ? <p className={styles.hint} data-testid="recalc-note">{PLAN_DAY_WORDS.drawerRecalc(firstName)}</p> : null}
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
    </AdaptiveDialog>
  );
}
