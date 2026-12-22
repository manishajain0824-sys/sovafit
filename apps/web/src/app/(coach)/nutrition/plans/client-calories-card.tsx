'use client';

import { groupNumber } from '@caltracker/shared';
import { PainterCard } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import styles from './plans.module.css';

const APOS = '’';

/**
 * The client's calories card (Version 24), first part: the title, the "Showing" switcher for 2 or more clients, the goal,
 * and the no-goal line. BMR, Maintenance, At this intake, the Edit pill and the Food notes row come with the drawer.
 */
export function ClientCaloriesCard({ names, showing, onShow, goal }: { names: readonly { id: string; firstName: string }[]; showing: string; onShow: (id: string) => void; goal: number | null }) {
  const who = names.find((n) => n.id === showing)?.firstName ?? '';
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
      <h2 className={styles.ctitle}>{who}{APOS}s calories</h2>
      {goal === null ? (
        <p className={cx(styles.msg, styles.msgNote)} data-testid="no-goal">{who} has no goal yet. Set a goal to see day targets.</p>
      ) : (
        <div className={styles.goalRow}>
          <span className={styles.label}>Goal</span>
          <span className={cx(styles.goalBig, styles.num)} data-testid="goal">{groupNumber(goal)}</span>
          <span className={styles.tail}>kcal</span>
        </div>
      )}
    </PainterCard>
  );
}
