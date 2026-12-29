import { Fragment } from 'react';
import { SUPPORT_EMAIL } from '@caltracker/shared';
import styles from './subscription.module.css';

/** A sentence from words.ts: `**bold**` parts in bold, the support address as a link. */
export function PlanWords({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : (
      <Fragment key={i}>
        {part.split(SUPPORT_EMAIL).map((piece, j) => (
          <Fragment key={j}>
            {j > 0 ? <a className={styles.mail} href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> : null}
            {piece}
          </Fragment>
        ))}
      </Fragment>
    ));
}
