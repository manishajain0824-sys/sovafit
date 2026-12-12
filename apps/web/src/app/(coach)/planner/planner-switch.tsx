import { cx } from '@/components/ui/cx';
import styles from './planner-switch.module.css';

/** An on/off switch (track + thumb) with a fixed label; the label never changes with the state. Tap area is at least 44 px. */
export function PlannerSwitch({
  label,
  on,
  onToggle,
  className,
  testId,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
  className?: string | undefined;
  testId?: string | undefined;
}) {
  return (
    <button type="button" role="switch" aria-checked={on} className={cx(styles.switch, className)} data-testid={testId} onClick={onToggle}>
      <span className={styles.label}>{label}</span>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.thumb} />
      </span>
    </button>
  );
}
