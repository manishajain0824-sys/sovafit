import { answerSections, formFlags, type FormAnswers, type FormDoc } from '@caltracker/shared';
import { FlagIcon } from './form-icons';
import styles from './answer-list.module.css';

/** A form's answers, read-only (board QN8): "2 to follow up" first, then each section as question + plain answer. */
export function AnswerList({ doc, answers }: { doc: FormDoc; answers: FormAnswers }) {
  const flags = formFlags(doc, answers);
  const sections = answerSections(doc, answers);
  return (
    <>
      {flags.length > 0 ? (
        <div className={styles.flags} role="note">
          <p className={styles.flagsTitle}>
            <FlagIcon size={14} />
            {`${flags.length} to follow up`}
          </p>
          <ul className={styles.flagList}>
            {flags.map((f) => (
              <li key={f.questionId}>
                <b>{f.label}</b>
                {f.detail ? ` · ${f.detail}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className={styles.sections}>
        {sections.map((s) => (
          <section key={s.id} className={styles.section} aria-label={s.title}>
            <h3 className={styles.kicker}>{s.title}</h3>
            <dl className={styles.rows}>
              {s.rows.map((r) => (
                <div key={r.questionId} className={styles.row} data-flagged={r.flagged ? '' : undefined}>
                  <dt className={styles.q}>{r.label}</dt>
                  <dd className={styles.a}>
                    {r.value}
                    {r.flagged ? (
                      <span className={styles.followUp}>
                        <FlagIcon size={11} /> Follow up
                      </span>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {sections.length === 0 ? <p className={styles.q}>No answers.</p> : null}
      </div>
    </>
  );
}
