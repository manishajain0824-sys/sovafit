import { cx } from '@/components/ui/cx';
import styles from './home.module.css';

/** Home loading: the greeting and the two columns, quiet. Also the shell's placeholder while the gate checks. */
export function HomeSkeleton() {
  return (
    <div className={styles.page} role="status" aria-busy="true" aria-label="Loading">
      <div className={cx(styles.skeleton, styles.skeletonTitle)} />
      <div className={styles.columns}>
        <div className={cx(styles.skeleton, styles.skeletonList)} />
        <div className={cx(styles.skeleton, styles.skeletonList)} />
      </div>
    </div>
  );
}
