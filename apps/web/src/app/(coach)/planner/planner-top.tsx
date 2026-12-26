'use client';

import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import { ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { IconButton, PainterCard } from '@/components/ui/painter-kit';
import { ProgressRing } from '@/components/program-progression/ring';
import type { ProgramScope } from './scope';
import styles from './planner.module.css';

export type PlannerProgram = { id: string; name: string; weeks: number };

export const href = (q: Record<string, string>) => `/planner?${new URLSearchParams(q).toString()}`;
const scopeQuery = (scope: ProgramScope): Record<string, string> => (scope === 'full' ? { scope: 'full' } : {});
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const Chevron = ({ dir }: { dir: 'left' | 'right' }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === 'left' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
  </svg>
);

type Props = {
  mode: 'picked' | 'program';
  programs: PlannerProgram[];
  program: PlannerProgram | null;
  week: number;
  scope: ProgramScope;
  /** Workouts on screen: the week's workouts, or the picked ones. */
  workoutCount: number;
  pickedIds: string[];
  /** The "Add a workout" search box (Picked). */
  addWorkout: ReactNode;
  onGo: (to: string) => void;
  onJump: () => void;
};

/**
 * The top of the Planner on every width: Picked | Program, then one hero card (the program or the picked workouts,
 * then "Analytics for" with its jump link). Every control keeps what it did before; only the layout moved.
 */
export function PlannerTop({ mode, programs, program, week, scope, workoutCount, pickedIds, addWorkout, onGo, onJump }: Props) {
  const pickId = useId();
  const pct = program ? Number(((week / program.weeks) * 100).toFixed(1)) : 0;
  const jump = (
    <button type="button" className={styles.heroLink} onClick={onJump} data-ph-capture-attribute-label="planner_analytics">
      Jump to analytics
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 5v14M6 13l6 6 6-6" />
      </svg>
    </button>
  );
  // Two halves (side by side on a wide screen) whenever the analytics half exists: always for Picked, with a program picked for Program.
  // Two halves only where the right half has a switch to hold: Program with a program picked.
  const split = mode === 'program' && program !== null;
  return (
    <>
      <div role="group" aria-label="Planner view" className={cx(styles.seg, styles.modeSeg)}>
        <Link href={href(pickedIds.length ? { w: pickedIds.join(',') } : {})} className={cx(styles.segItem, styles.modeItem)} aria-current={mode === 'picked' ? 'page' : undefined} data-ph-capture-attribute-label="planner_mode_picked">
          Picked
        </Link>
        <Link
          href={href(program ? { program: program.id, week: String(week) } : { mode: 'program' })}
          className={cx(styles.segItem, styles.modeItem)}
          aria-current={mode === 'program' ? 'page' : undefined}
          data-ph-capture-attribute-label="planner_mode_program"
        >
          Program
        </Link>
      </div>
      <PainterCard variant="hero" className={cx(styles.hero, split && styles.heroSplit, mode === 'picked' && styles.heroNarrow)} aria-label={mode === 'program' ? 'Program' : 'Picked workouts setup'} role="region">
        {mode === 'program' ? (
          <>
            <div className={styles.heroHalf}>
            <div className={styles.heroHead}>
              <label htmlFor={pickId} className={cx('lbl', styles.heroLabel)}>
                Program
              </label>
              {program ? (
                <ButtonLink href={`/programs/${program.id}?week=${week}`} variant="quiet" size="compact" className={styles.heroLinkButton}>
                  <Chevron dir="left" />
                  Back to program
                </ButtonLink>
              ) : null}
            </div>
            <span className={styles.selectWrap}>
            <select id={pickId} className={styles.select} value={program?.id ?? ''} onChange={(e) => onGo(e.target.value ? href({ program: e.target.value, week: '1' }) : href({ mode: 'program' }))}>
              <option value="">Pick a program…</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
              <svg className={styles.selectChevron} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </span>
            {program ? (
                <div className={styles.weekRow}>
                  <IconButton
                    aria-label="Previous week"
                    aria-disabled={week <= 1 || undefined}
                    className={styles.weekArrow}
                    onClick={() => week > 1 && onGo(href({ program: program.id, week: String(week - 1), ...scopeQuery(scope) }))}
                  >
                    <Chevron dir="left" />
                  </IconButton>
                  <div className={styles.weekMid}>
                    <ProgressRing percent={pct} size={44} label={`${pct}% complete`}>
                      <span className={styles.ringPct}>{Math.round(pct)}%</span>
                    </ProgressRing>
                    <span className={styles.weekText}>
                      <b className={styles.weekLabel}>
                        Week {week} of {program.weeks}
                      </b>
                      <span className={styles.weekCount}>{plural(workoutCount, 'workout')}</span>
                    </span>
                  </div>
                  <IconButton
                    aria-label="Next week"
                    aria-disabled={week >= program.weeks || undefined}
                    className={styles.weekArrow}
                    onClick={() => week < program.weeks && onGo(href({ program: program.id, week: String(week + 1), ...scopeQuery(scope) }))}
                  >
                    <Chevron dir="right" />
                  </IconButton>
                </div>
            ) : null}
            </div>
            {program ? (
              <>
                <hr className={styles.heroRule} />
                <div className={styles.heroHalf}>
                <div className={styles.heroHead}>
                  <span className={cx('lbl', styles.heroLabel)}>Analytics for</span>
                  {jump}
                </div>
                <div role="group" aria-label="Analytics scope" className={cx(styles.seg, styles.modeSeg, styles.scopeSeg)}>
                  <Link href={href({ program: program.id, week: String(week) })} className={cx(styles.segItem, styles.modeItem)} aria-current={scope === 'week' ? 'page' : undefined} data-ph-capture-attribute-label="planner_scope_week">
                    This Week
                  </Link>
                  <Link href={href({ program: program.id, week: String(week), scope: 'full' })} className={cx(styles.segItem, styles.modeItem)} aria-current={scope === 'full' ? 'page' : undefined} data-ph-capture-attribute-label="planner_scope_full">
                    Full Program
                  </Link>
                </div>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <>
            <div className={styles.heroHalf}>
            <div className={styles.heroHead}>
              <span className={cx('lbl', styles.heroLabel)}>Compare</span>
              {pickedIds.length > 0 ? (
                <button type="button" className={styles.heroLink} onClick={() => onGo('/planner')}>
                  Clear all
                </button>
              ) : null}
            </div>
            <div className={styles.pickedText}>
              <b className={styles.pickedTitle}>Picked workouts</b>
              <span className={styles.weekCount}>{plural(workoutCount, 'workout')}</span>
            </div>
            {addWorkout}
            </div>
            <hr className={styles.heroRule} />
            <div className={styles.heroHalf}>
            <div className={styles.heroHead}>
              <span className={cx('lbl', styles.heroLabel)}>Analytics</span>
              {jump}
            </div>
            </div>
          </>
        )}
      </PainterCard>
    </>
  );
}
