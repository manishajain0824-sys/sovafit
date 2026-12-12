import Link from 'next/link';
import { pickProgramRun, programPosition, type IsoDate, type ProgramRun } from '@caltracker/shared';
import { Card } from '@/components/ui';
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
        <Link href={`/clients/${clientId}/progression`} prefetch={false} className={styles.headLink}>
          <h2 id="program-progression-heading" className={styles.heading}>Program progression</h2>
          <ChevronIcon direction="right" />
        </Link>
      ) : (
        <h2 id="program-progression-heading" className={styles.heading}>Program progression</h2>
      )}
      {run ? <Summary run={run} today={today} /> : <p className={styles.caption}>No program running.</p>}
    </Card>
  );
}

function Summary({ run, today }: { run: ProgramRun; today: IsoDate }) {
  const p = programPosition(run, today);
  return (
    <div className={styles.summary} data-testid="program-progression-card">
      <ProgressRing percent={p.percent} label={`${p.weeksDone} of ${p.weeks} weeks, ${p.percent}% complete`}>
        <span className={styles.ringBig}>{p.weeksDone} / {p.weeks}</span>
        <span className={styles.ringSmall}>Weeks</span>
      </ProgressRing>
      <ul className={styles.facts}>
        <li><Icon d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />{p.weeks}-week program</li>
        <li><Icon d="M6 20v-6M12 20V8M18 20v-9" />Week {p.week} of {p.weeks}</li>
        <li className={styles.noIcon}><span className={styles.accent}>{p.percent}%</span> complete</li>
      </ul>
    </div>
  );
}

/** A small outline icon (the card's fact rows), drawn in the text colour. */
function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" className={styles.factIcon} aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
