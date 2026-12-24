import { doseText, livePicks, suggestedWorkoutLine, workoutSections, type CorrectivePick, type OptionGroup } from '@caltracker/shared';
import { MarkChip } from '@/components/assessment-findings/labels';
import { ButtonLink, Card } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import base from './assessments.module.css';
import { SECTION_NAMES } from './suggested-groups';
import { OptionCaution } from './suggested-parts';
import styles from './suggested.module.css';

/**
 * The report's Suggested workout, its first card (Final A): the exercises by group. A person not in the app: kept with
 * the assessment, "Change exercises". A client: "Open in builder" (the Suggested workout screen makes it in the normal
 * builder). Finished with no confirmed muscle: the reason, no button. For the coach only: never printed.
 */
export function SuggestedWorkoutCard({
  groups,
  picks,
  firstName,
  person,
  href,
}: {
  groups: readonly OptionGroup[];
  picks: readonly CorrectivePick[];
  firstName: string;
  person: boolean;
  /** The Suggested workout screen. */
  href: string;
}) {
  const sections = workoutSections(groups, livePicks(groups, picks)).filter((s) => s.rows.length > 0);
  const count = sections.reduce((n, s) => n + s.rows.length, 0);
  if (count === 0) {
    return (
      <Card className={base.card} aria-labelledby="suggested-heading" data-testid="report-suggested" data-print-hide="">
        <h2 id="suggested-heading" className={base.heading}>Suggested workout</h2>
        <p className={base.caption}>
          {groups.length === 0 ? 'No muscle was confirmed in Findings, so there is no workout.' : 'Pick corrective exercises for the confirmed muscles.'}
        </p>
        {groups.length > 0 ? <ButtonLink href={href} variant="secondary" size="compact" className={styles.start} phSafe>Pick exercises</ButtonLink> : null}
      </Card>
    );
  }
  return (
    <Card className={cx(base.card, styles.reportCard)} aria-labelledby="suggested-heading" data-testid="report-suggested" data-print-hide="">
      <h2 id="suggested-heading" className={cx(base.heading, styles.reportHeading)}>Suggested workout</h2>
      <p className={base.caption}>{suggestedWorkoutLine(groups, count, firstName)}</p>
      <div className={cx(styles.reportColumns, sections.length === 1 && styles.reportOne)}>
        {sections.map((s) => (
          <section key={s.status} className={styles.reportSection} aria-labelledby={`report-${s.status}`}>
            <div className={styles.reportHead}>
              <h3 id={`report-${s.status}`} data-ph-safe="">{SECTION_NAMES[s.status]}</h3>
              <MarkChip status={s.status} />
            </div>
            <ul className={styles.rows}>
              {s.rows.map(({ option }) => (
                <li key={option.exerciseId}>
                  <div className={styles.reportRow}>
                    <span className={styles.name} data-ph-safe="">{option.name}</span>
                    <span className={styles.reportDose}>{doseText(option.dose)}</span>
                  </div>
                  <OptionCaution option={option} firstName={firstName} className={styles.reportCaution} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className={styles.reportFoot}>
        {person ? <p className={base.caption}>{`Kept with this assessment. Add ${firstName} as a client to put it on a day.`}</p> : null}
        <ButtonLink href={href} variant="secondary" size="compact" phSafe>{person ? 'Change exercises' : 'Open in builder'}</ButtonLink>
      </div>
    </Card>
  );
}
