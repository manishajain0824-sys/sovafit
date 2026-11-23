import type { HTMLAttributes } from 'react';
import { cx } from './cx';
import type { Tone } from './tile';
import styles from './ui.module.css';

/** A status chip: a tint plus a word (never colour alone). See `Tone` for what each one means. */
export type ChipTone = Tone;

export type ChipProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: ChipTone;
  /** Let a long label wrap onto several lines instead of staying on one. */
  wrap?: boolean;
  /** Its text, its labels (aria-label, title) and everything inside it are fixed product copy (never a name, number or anything typed): shown in session recordings. */
  phSafe?: boolean;
};

export function Chip({ tone = 'neutral', wrap = false, phSafe = false, className, ...rest }: ChipProps) {
  return <span {...rest} data-ph-safe={phSafe ? '' : undefined} className={cx(styles.chip, styles[`tone-${tone}`], wrap && styles.chipWrap, className)} />;
}
