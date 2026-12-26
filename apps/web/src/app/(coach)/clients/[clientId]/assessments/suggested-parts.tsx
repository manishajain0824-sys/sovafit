import { cautionText, uncheckedText, type ExerciseOption } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import styles from './suggested.module.css';

// Small pieces of the suggested workout, usable from server and client components alike (no 'use client').

/** The amber line of a cautioned exercise (and of one the safety rules could not check against an open flag). */
export function OptionCaution({ option, firstName, className }: { option: ExerciseOption; firstName: string; className?: string | undefined }) {
  if (option.caution) return <span className={cx(styles.caution, className)} data-testid="ex-caution">{cautionText(option.caution, firstName)}</span>;
  if (option.unchecked) return <span className={cx(styles.caution, className)} data-testid="ex-unchecked">{uncheckedText(option.unchecked)}</span>;
  return null;
}
