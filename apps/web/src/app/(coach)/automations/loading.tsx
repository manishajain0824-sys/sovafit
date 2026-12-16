import { PageHeader } from '@/components/ui';
import styles from './automations.module.css';

/** Shown while the page reads: the title, then grey blocks where the cards go (no spinner, no layout jump). */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading automations">
      <PageHeader title="Automations" />
      <div className={styles.page}>
        <div className={styles.skeleton} />
        <div className={styles.skeleton} />
        <div className={styles.skeleton} />
      </div>
    </div>
  );
}
