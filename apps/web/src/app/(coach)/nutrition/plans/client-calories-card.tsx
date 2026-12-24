'use client';

import { groupNumber, type ErrorCode } from '@caltracker/shared';
import { Button, ErrorText, PainterCard } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { intakeWords, type CalorieFigures } from '@/lib/client-calories';
import styles from './plans.module.css';

const APOS = '’';
const STAT_ICON = {
  goal: <><circle cx="11" cy="13" r="7.5" /><circle cx="11" cy="13" r="3" /><path d="M11 13l8.5-8.5M17 4.5h2.5V7" /></>,
  bmr: <path d="M3 12h4l2.5-6 4 12 2.5-6h5" />,
  maintenance: <path d="M12 4l8.5 4.5-8.5 4.5-8.5-4.5L12 4zM3.5 13.5l8.5 4.5 8.5-4.5" />,
  intake: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M8 3v4M16 3v4M8.5 13.5l2.5 2.5 4.5-5" /></>,
} as const;
/** A stat label with its quiet icon (picture `.lab` + `.i24.q`). */
export const StatLabel = ({ k, children }: { k: keyof typeof STAT_ICON; children: string }) => (
  <span className={styles.statLabel}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.statIcon}>{STAT_ICON[k]}</svg>{children}</span>
);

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
        <h2 className={styles.ctitle}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.titleIcon}><g fill="currentColor" stroke="none" fillRule="evenodd"><path d="M13.5 1.5c.5 4 5.5 6 5.5 12a7 7 0 0 1-14 0c0-2.8 1.3-4.8 2.8-6.2.2 2 1 3.2 2.2 3.6C9.8 7.5 11.2 4 13.5 1.5zM12 10c.5 2.2 3.2 3.4 3.2 6.2a3.2 3.2 0 0 1-6.4 0c0-2.5 2.4-3.8 3.2-6.2z" /></g></svg>{who}{APOS}s calories</h2>
        {onEdit ? <Button variant="secondary" size="compact" className={cx(styles.pill, styles.glowEdit, goal === null && who !== '' && styles.editNoGoal)} onClick={onEdit} phSafe data-testid="edit-calories"><span className={styles.editFull}>{who !== '' ? <>Edit {who}{APOS}s calories</> : 'Edit calories'}</span><span className={styles.editShort}>Edit calories ›</span></Button> : null}
      </div>
      {savedNote ? <p className={styles.savedNote} aria-live="polite" data-testid="goal-saved">{savedNote}</p> : null}
      {goal === null ? (
        <p className={cx(styles.msg, styles.msgNote)} data-testid="no-goal">{who} has no goal yet. Set a goal to see day targets.</p>
      ) : (
        <div className={styles.stats}>
          <div className={styles.stat}>
            <StatLabel k="goal">Goal</StatLabel>
            <span><span className={cx(styles.goalBig, styles.num)} data-testid="goal">{groupNumber(goal)}</span> <span className={styles.tail}>kcal</span></span>
          </div>
          {figures !== undefined ? (
            <>
              <div className={styles.stat}>
                <StatLabel k="bmr">BMR</StatLabel>
                <span className={styles.num} data-testid="bmr">{figures?.bmr != null ? <>{groupNumber(figures.bmr)} <span className={styles.tail}>kcal</span></> : dash}</span>
              </div>
              <div className={styles.stat}>
                <StatLabel k="maintenance">Maintenance</StatLabel>
                <span className={styles.num} data-testid="maintenance">{figures?.maintenance != null ? <>{groupNumber(figures.maintenance)} <span className={styles.tail}>kcal</span></> : dash}</span>
              </div>
              {words ? (
                <div className={styles.stat}>
                  <StatLabel k="intake">At this intake</StatLabel>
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
