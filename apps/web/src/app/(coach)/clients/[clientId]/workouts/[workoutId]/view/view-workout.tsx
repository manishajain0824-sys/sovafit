import { Fragment } from 'react';
import type { UnitsLike, WorkoutDoc } from '@caltracker/shared';
import { previewGroups } from './preview-model';
import styles from './view.module.css';

const KIND_LABEL = { straight: null, superset: 'Superset', choice: 'Choose one' } as const;

/** The day's exercises, sets and targets as plain text (no inputs): a server component. */
export function ViewWorkout({ doc, units }: { doc: WorkoutDoc; units: UnitsLike }) {
  const groups = previewGroups(doc, units);
  return (
    <>
      {doc.notes ? <p className={styles.notes}>{doc.notes}</p> : null}
      {groups.map((g) => (
        <Fragment key={g.id}>
          {g.heading ? <h2 className={styles.heading}>{g.heading}</h2> : null}
          <ul className={styles.list} aria-label={g.heading ?? 'Exercises'}>
            {g.blocks.map((b) => (
              <li key={b.id} className={styles.card}>
                {b.amrap || KIND_LABEL[b.kind] ? <p className={styles.kind}>{b.amrap ?? KIND_LABEL[b.kind]}</p> : null}
                {b.exercises.map((e) => (
                  <div key={e.id} className={styles.exercise}>
                    <h3 className={styles.name}>{e.name}</h3>
                    {b.amrap ? (
                      <p className={styles.meta}>{e.perRound}</p>
                    ) : (
                      <p className={styles.meta}>
                        {e.sets} {e.sets === 1 ? 'set' : 'sets'}
                        <span className={styles.visuallyHidden}>: {e.spoken}</span>
                        <span aria-hidden="true"> · {e.summary}</span>
                      </p>
                    )}
                    {e.tag ? <p className={styles.sub}>{e.tag}</p> : null}
                    {e.rest && !b.amrap ? <p className={styles.sub}>{e.rest}</p> : null}
                    {e.note ? <p className={styles.sub}>{e.note}</p> : null}
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </>
  );
}
