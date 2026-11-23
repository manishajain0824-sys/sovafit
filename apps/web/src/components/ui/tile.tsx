import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import styles from './ui.module.css';

/**
 * Status tones, named for what they mean (UI rules §2): `neutral` (fill), `success` (sage, done / on track), `warning`
 * (amber), `info` (blue), `error` (red), `achievement` (copper outline: PRs, stickers, goals) and `live` (someone is
 * training right now). Each pairs a tint with readable text in both themes; the words carry the meaning.
 */
export type Tone = 'neutral' | 'success' | 'warning' | 'info' | 'error' | 'achievement' | 'live';

export type TileProps = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  tone?: Tone;
  label: ReactNode;
  value: ReactNode;
  /** The caption (`label`) is fixed product copy: shown in session recordings. The value (a number) stays hidden. */
  phSafe?: boolean;
};

/** Stat tile: small caption plus a big serif number, on the `fill` tint unless a tone says otherwise. */
export function Tile({ tone = 'neutral', label, value, phSafe = false, className, ...rest }: TileProps) {
  return (
    <div {...rest} className={cx(styles.tile, styles[`tone-${tone}`], className)}>
      <p className={styles.tileLabel} data-ph-safe={phSafe ? '' : undefined}>{label}</p>
      <p className={styles.tileValue}>{value}</p>
    </div>
  );
}
