import type { ReactNode } from 'react';
import styles from './client-chart.module.css';

/** The line above a plot: its colour, name and note on the left, the picked point's number on the right. */
export function SeriesHead({ tone, name, note, value, testId }: { tone: 'weight' | 'second'; name: string; note: ReactNode; value: string; testId?: string }) {
  return (
    <p className={styles.head} data-testid={testId}>
      <span className={`${styles.swatch} ${tone === 'weight' ? styles.swatchWeight : styles.swatchSecond}`} aria-hidden="true" />
      {/* The note wraps under the name on a narrow card; the number stays at the right. */}
      <span className={styles.label}>
        <span className={styles.name}>{name}</span>{' '}
        <span className={styles.note}>{note}</span>
      </span>
      <strong className={styles.value}>{value}</strong>
    </p>
  );
}
