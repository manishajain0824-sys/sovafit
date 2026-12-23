'use client';

import { useRef, useState } from 'react';
import { PLAN_DAY_WORDS, groupNumber } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import { AdaptiveDialog, Button, ErrorText, TextField, type AdaptiveDialogHandle, type FieldError } from '@/components/ui';
import type { ErrorCode } from '@caltracker/shared';
import { bmrSourceLines, goalEdit, targetsInput, intakeWords, type CalorieFigures } from '@/lib/client-calories';
import { saveTargets } from '../../clients/[clientId]/food-tab/actions';
import { StatLabel } from './client-calories-card';
import styles from './plans.module.css';

const APOS = '’';

/**
 * "Edit calories" (Version 24, frames 4, 4b, 17a, 17b): the goal only. The Weekly plan row is display only (Luis, answer 6).
 * Save changes the client's goal (set_nutrition_targets, her grams stay); the plan page then recalculates every day.
 */
export function EditCaloriesDrawer({ clientId, firstName, goal, protein, carbs, fat, figures, figuresFailed = null, onRetryFigures, weekly, onSaved, onClose }: {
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
  onRetryFigures?: (() => void) | undefined;
  /** Read only: "Linear" or "Zigzag", and the caption under it ("Higher days Sat + Sun"). */
  weekly: { pattern: string; caption: string | null };
  onSaved: (kcal: number) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [text, setText] = useState(goal === null ? '' : groupNumber(goal));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const { kcal, dirty, canSave } = goalEdit(text, goal);
  const words = kcal !== null && figures ? intakeWords(kcal, figures) : null;
  const bmrLines = figures ? bmrSourceLines(figures) : [];
  // Look 6 (M5): the Source line is for a stale BMR only (frame 4 state E); fresh ones show no source line.
  const stale = figures ? figures.oldScanWeeks !== null || figures.weightMoved : false;
  const save = async () => {
    if (kcal === null) return;
    setPending(true);
    const out = await saveTargets(clientId, targetsInput(kcal, { protein, carbs, fat }));
    setPending(false);
    if (!out.ok) return setError({ code: out.code });
    onSaved(kcal);
    void ref.current?.close();
  };
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="meal-plan-calories"
      side
      fullScreenOnPhone
      title="Edit calories"
      subtitle={`${firstName}${APOS}s calories`}
      subtitleFirst
      className={cx(styles.goalDrawer)}
      onClose={onClose}
      dirty={dirty}
      discardText="Your goal edit has not been saved."
      discardBox
      busy={pending}
      footer={<Button onClick={() => void save()} pending={pending} disabled={!canSave} disabledReason={kcal === null ? 'Enter a goal' : 'Change the goal first'} phSafe data-testid="goal-save">Save</Button>}
    >
      {figuresFailed !== null ? (
        <div className={styles.bmrBlock} data-testid="bmr-failed"><ErrorText code={figuresFailed} />{onRetryFigures ? <button type="button" className={styles.link} onClick={onRetryFigures} data-testid="figures-retry">Try again</button> : null}</div>
      ) : figures === undefined ? null : figures && figures.bmr !== null ? (
        <div className={styles.bmrBlock} data-testid="bmr-block">
          <div className={styles.bmrInfoRow}>
          <div className={styles.trio}>
            <div><StatLabel k="bmr">BMR</StatLabel><span className={styles.num}>{groupNumber(figures.bmr)}</span></div>
            <div><StatLabel k="maintenance">Maintenance</StatLabel><span className={styles.num}>{figures.maintenance === null ? '—' : groupNumber(figures.maintenance)}</span></div>
            <div><StatLabel k="goal">Goal</StatLabel><span className={styles.num}>{kcal === null ? '—' : groupNumber(kcal)}{words?.chip ? <span className={styles.dchip}>{words.chip}</span> : null}</span></div>
          </div>
          {bmrLines.length > 0 ? <button type="button" className={styles.infoBtn} aria-label="About the BMR" aria-expanded={infoOpen} onClick={() => setInfoOpen((v) => !v)} data-testid="bmr-info">i</button> : null}
          </div>
          {infoOpen && stale ? (
            <div className={styles.bmrNote} data-testid="bmr-source">
              {bmrLines.filter((l) => l.startsWith('Source')).map((l) => <p key={l} className={styles.bmrNote}>{l}</p>)}
            </div>
          ) : null}
          {words ? (
            <p className={styles.hint} data-testid="at-this-intake"><span className={styles.label}>At this intake</span> <b>{words.weekly}</b>{words.fourWeeks ? <span className={styles.weeks}>{` ${words.fourWeeks}`}</span> : null}</p>
          ) : kcal === null ? (
            // 17a: an empty goal field leaves the projection lines as a dash.
            <p className={styles.hint} data-testid="at-this-intake"><span className={styles.label}>At this intake</span> <b>–</b></p>
          ) : null}
          {infoOpen ? bmrLines.filter((l) => !l.startsWith('Source')).map((l) => <p key={l} className={styles.bmrNote} data-testid="scan-old"><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.msgIcon}><path d="M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17.2v.1" /></svg>{l}</p>) : null}
          {words?.warnings.map((w) => <p key={w} className={cx(styles.hint, styles.intakeWarn)} data-testid="intake-warning"><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.msgIcon}><path d="M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17.2v.1" /></svg>{w}</p>)}
        </div>
      ) : (
        <div className={styles.bmrBlock} data-testid="no-bmr">
          <h3 className={styles.ctitle}>No BMR on file</h3>
          <p className={styles.hint}>No resting energy yet. Add a weigh-in, an InBody scan, or a calculation with height and age (sex too).</p>
          <a className={styles.calcLink} href="/calculators" target="_blank" rel="noopener noreferrer" data-testid="open-calculator">Open the Calculator in a new tab</a>
          <p className={styles.hint}>Your meal plan stays open here.</p>
        </div>
      )}
      <TextField label="Goal (kcal)" inputMode="numeric" value={text} onChange={(e) => { setError(null); setText(e.target.value); }} onBlur={() => setText((v) => { const d = v.replace(/,/g, ''); return /^\d+$/.test(d) ? groupNumber(Number(d)) : v; })} data-testid="goal-input" autoComplete="off" />
      <div className={styles.field}>
        <span className={styles.label}>Weekly plan</span>
        <div className={cx(styles.pillSeg, styles.segText)} role="img" aria-label={`Weekly plan: ${weekly.pattern}`} data-testid="weekly-readonly" data-pattern={weekly.pattern}>
          {(['Linear', 'Zigzag', ...(weekly.pattern === 'Training / rest' ? ['Training / rest'] : [])] as const).map((k) => (
            <span key={k} className={cx(styles.pillSegBtn, styles.segTextItem)} data-on={weekly.pattern === k ? 'true' : 'false'}>{k}</span>
          ))}
        </div>
        {weekly.caption ? <span className={styles.hint}>{weekly.caption}</span> : null}
      </div>
      {dirty ? <p className={cx(styles.hint, styles.recalcBox)} data-testid="recalc-note">{PLAN_DAY_WORDS.drawerRecalc(firstName)}</p> : null}
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
    </AdaptiveDialog>
  );
}
