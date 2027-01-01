import Link from 'next/link';
import { pickProgramRun, programPosition, type IsoDate, type ProgramRun } from '@caltracker/shared';
import { Card } from '@/components/ui';
import { CardIcon } from '@/components/ui/card-icon';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { ProgressRing } from './ring';
import styles from './program-progression.module.css';

/**
 * The client Overview's "Program progression" card: the ring (weeks done of the program), its length, the current week
 * and the percent complete. The whole title row opens the full page. With no program running it says so, in one line.
 */
export function ProgramProgressionCard({ clientId, runs, today }: { clientId: string; runs: readonly ProgramRun[]; today: IsoDate }) {
  const run = pickProgramRun(runs, today);
  return (
    <Card className={styles.card} aria-labelledby="program-progression-heading">
      {run ? (
        <Link href={`/clients/${clientId}/progression`} prefetch={false} className={styles.headLink} data-card-head="">
          <CardIcon name="program" />
          <h2 id="program-progression-heading" className={styles.heading}>Program progression</h2>
          <ChevronIcon direction="right" />
        </Link>
      ) : (
        <div data-card-head="">
          <CardIcon name="program" />
          <h2 id="program-progression-heading" className={styles.heading}>Program progression</h2>
        </div>
      )}
      {run ? <Summary run={run} today={today} /> : <p className={styles.caption}>No program running.</p>}
    </Card>
  );
}

function Summary({ run, today }: { run: ProgramRun; today: IsoDate }) {
  const p = programPosition(run, today);
  return (
    <div className={styles.summary} data-testid="program-progression-card">
      <ProgressRing size={112} percent={p.percent} label={`${p.weeksDone} of ${p.weeks} weeks, ${p.percent}% complete`}>
        <span className={styles.ringBig}>{p.weeksDone} / {p.weeks}</span>
        <span className={styles.ringSmall}>weeks</span>
      </ProgressRing>
      <div className={styles.words}>
        <p className={styles.percent}>
          {p.percent}%<span> complete</span>
        </p>
        <p className={styles.week}>Week {p.week} of {p.weeks}</p>
        <p className={styles.caption}>{p.weeks}-week program</p>
      </div>
    </div>
  );
}
