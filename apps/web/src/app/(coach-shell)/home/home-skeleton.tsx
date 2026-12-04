import { cx } from '@/components/ui/cx';
import { HOME_V2_EVERYONE } from '@/lib/home-v2';
import styles from './home.module.css';
import v2 from './v2/v2.module.css';

/**
 * Home loading, quiet. Also the shell's placeholder while the gate checks. With the redesigned Home for every coach
 * (HOME_V2_EVERYONE) it has that Home's shape (greeting, search, quick actions, the assessment and overview cards, then
 * the sections), so nothing jumps when it lands; otherwise today's Home's greeting and two columns.
 */
export function HomeSkeleton() {
  if (HOME_V2_EVERYONE) {
    return (
      <div className={v2.page} role="status" aria-busy="true" aria-label="Loading" data-home-skeleton="">
        <div className={cx(styles.skeleton, styles.skeletonTitle)} />
        <div className={cx(styles.skeleton, styles.skeletonBar)} />
        <div className={cx(styles.skeleton, styles.skeletonBar)} />
        <div className={v2.grid}>
          <div className={cx(styles.skeleton, styles.skeletonFeature, v2.wide)} />
          <div className={cx(styles.skeleton, styles.skeletonFeature, v2.wide)} />
          <div className={cx(styles.skeleton, styles.skeletonList)} />
          <div className={cx(styles.skeleton, styles.skeletonList)} />
        </div>
      </div>
    );
  }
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
