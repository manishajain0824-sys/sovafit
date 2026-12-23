'use client';

import { groupNumber, type ErrorCode } from '@caltracker/shared';
import { Button, ErrorText, PainterCard } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { intakeWords, type CalorieFigures } from '@/lib/client-calories';
import styles from './plans.module.css';

const APOS = '’';

/**
 * The client's calories card (Version 24): title and the Edit pill, the "Showing" switcher for 2 or more clients, the goal,
 * BMR, Maintenance and At this intake (a dash where there is no BMR), the "Goal saved" line, and the no-goal line.
 * The Food notes row is not built here (its panel comes later).
 */
export function ClientCaloriesCard({ names, showing, onShow, goal, figures, figuresFailed = null, onRetryFigures, onEdit, savedNote, children }: {
  names: readonly { id: string; firstName: string }[];
  showing: string;
  onShow: (id: string) => void;
  goal: number | null;
  /** Null while loading or when they could not be loaded: the figures show a dash. */
  figures?: CalorieFigures | null;
  /** The figures could not be loaded: the error line and Try again show in the same slot. */
  figuresFailed?: ErrorCode | null;
  onRetryFigures?: (() => void) | undefined;
  onEdit?: () => void;
  savedNote?: string | null;
  children?: React.ReactNode;
}) {
  const who = names.find((n) => n.id === showing)?.firstName ?? '';
  const words = goal !== null && figures ? intakeWords(goal, figures) : null;
  const dash = <span aria-label="no figure">—</span>;
  return (
    <PainterCard variant="l1" className={cx(styles.block, styles.calCard)}>
      {names.length > 1 ? (
        <div className={styles.showing} role="group" aria-label="Showing">
          <span className={styles.label}>Showing</span>
          <div className={styles.pillSeg}>
            {names.map((n) => (
              <button key={n.id} type="button" className={styles.pillSegBtn} aria-pressed={n.id === showing} onClick={() => onShow(n.id)} data-testid={`showing-${n.id}`}>{n.firstName}</button>
            ))}
          </div>
        </div>
      ) : null}
      <div className={styles.chead}>
        <h2 className={styles.ctitle}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.titleIcon}><path d="M12 3c1 3 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z" /></svg>{who}{APOS}s calories</h2>
        {onEdit ? <Button variant="secondary" size="compact" className={cx(styles.pill, styles.glowEdit)} onClick={onEdit} phSafe data-testid="edit-calories"><span className={styles.editFull}>Edit {who}{APOS}s calories</span><span className={styles.editShort}>Edit calories ›</span></Button> : null}
      </div>
      {savedNote ? <p className={styles.savedNote} aria-live="polite" data-testid="goal-saved">{savedNote}</p> : null}
      {goal === null ? (
        <p className={cx(styles.msg, styles.msgNote)} data-testid="no-goal">{who} has no goal yet. Set a goal to see day targets.</p>
      ) : (
        <div className={styles.stats}>
          <div className={styles.stat}>
            <span className={styles.label}>Goal</span>
            <span><span className={cx(styles.goalBig, styles.num)} data-testid="goal">{groupNumber(goal)}</span> <span className={styles.tail}>kcal</span></span>
          </div>
          {figures !== undefined ? (
            <>
              <div className={styles.stat}>
                <span className={styles.label}>BMR</span>
                <span className={styles.num} data-testid="bmr">{figures?.bmr != null ? <>{groupNumber(figures.bmr)} <span className={styles.tail}>kcal</span></> : dash}</span>
              </div>
              <div className={styles.stat}>
                <span className={styles.label}>Maintenance</span>
                <span className={styles.num} data-testid="maintenance">{figures?.maintenance != null ? <>{groupNumber(figures.maintenance)} <span className={styles.tail}>kcal</span></> : dash}</span>
              </div>
              {words ? (
                <div className={styles.stat}>
                  <span className={styles.label}>At this intake</span>
                  <span data-testid="at-this-intake">{words.weekly}</span>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      )}
      {goal !== null && figuresFailed !== null ? (
        <div className={styles.notesRow} data-testid="figures-failed">
          <ErrorText code={figuresFailed} />
          {onRetryFigures ? <button type="button" className={styles.link} onClick={onRetryFigures} data-testid="figures-retry-card">Try again</button> : null}
        </div>
      ) : null}
      {children}
    </PainterCard>
  );
}
