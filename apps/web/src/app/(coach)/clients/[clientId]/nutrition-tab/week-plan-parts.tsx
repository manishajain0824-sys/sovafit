import type { ReactNode } from 'react';
import { DAY_KIND_LABELS, groupNumber, type DayKind } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import styles from './week-plan.module.css';

// N3 coach web: the small pieces of the weekly plan card (owner-signed mockup v63). Icons are in-house line icons
// (24 viewBox, 1.75 stroke), decorative: a word always sits beside them.

const PATHS: Record<string, ReactNode> = {
  line: <path d="M3 12h18M3 12h.01M21 12h.01" />,
  zigzag: <path d="M4 17l4-9 4 9 4-9 4 9" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17M8.5 15l2.3 2.3 4.2-4.6" />
    </>
  ),
  up: <path d="M12 19V6M6 11l6-6 6 6" />,
  down: <path d="M12 5v13M6 13l6 6 6-6" />,
  dumbbell: <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />,
  bowl: <path d="M3.5 11h17a8.5 8.5 0 0 1-17 0ZM8 7c0-1.5 1-1.5 1-3M12 7c0-1.5 1-1.5 1-3M16 7c0-1.5 1-1.5 1-3" />,
  flat: <path d="M5 12h14" />,
  chevronUp: <path d="M6 15l6-6 6 6" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  alert: (
    <>
      <path d="M12 4l9 16H3L12 4Z" />
      <path d="M12 10v4.5M12 17.5v.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8v.01" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, className }: { name: IconName; className?: string | undefined }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={cx(styles.icon, className)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}

const KIND_ICON: Record<DayKind, IconName> = { standard: 'flat', higher: 'up', lower: 'down', training: 'dumbbell', rest: 'bowl' };
const KIND_CLASS: Record<DayKind, string> = {
  standard: styles.kStandard ?? '',
  higher: styles.kHigher ?? '',
  lower: styles.kLower ?? '',
  training: styles.kTraining ?? '',
  rest: styles.kRest ?? '',
};

/** Training / Rest: solid green, white text. Higher: amber up arrow. Lower: blue down arrow. Always a word too. */
export function KindChip({ kind }: { kind: DayKind }) {
  const arrow = kind === 'higher' ? 'up' : kind === 'lower' ? 'down' : null;
  return (
    <span className={cx(styles.kind, KIND_CLASS[kind])} data-kind={kind}>
      {arrow ? <Icon name={arrow} className={styles.kindArrow} /> : null}
      {DAY_KIND_LABELS[kind]}
    </span>
  );
}

export type TileData = {
  /** "Mon 7". */
  label: string;
  kind: DayKind;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Training / rest: the scheduled workout's name, or "No workout". */
  workout?: string;
  below: boolean;
  floor: number;
};

/** One day of the week preview: an accent card (3 px left bar, left gradient, icon tile). */
export function DayTile({ d }: { d: TileData }) {
  const g = (n: number) => groupNumber(Math.round(n * 10) / 10);
  const aria = `${d.label}, ${DAY_KIND_LABELS[d.kind].toLowerCase()}, ${groupNumber(d.calories)} kcal${d.below ? `, under the ${groupNumber(d.floor)} kcal recommended lowest` : ''}`;
  return (
    <div className={cx(styles.tile, d.below && styles.tileBad)} tabIndex={0} aria-label={aria} data-day-kind={d.kind}>
      <span className={styles.tileIcon}>
        <Icon name={KIND_ICON[d.kind]} />
      </span>
      <b className={styles.tileDay}>{d.label}</b>
      <KindChip kind={d.kind} />
      <b className={styles.tileKcal}>
        {groupNumber(d.calories)} <small>kcal</small>
      </b>
      {d.workout !== undefined ? <span className={styles.tileSub}>{d.workout}</span> : null}
      {d.below ? (
        <span className={styles.tileBelow}>
          <Icon name="alert" className={styles.inlineIcon} />
          Under lowest
        </span>
      ) : null}
      <span className={styles.tileMac}>
        {g(d.protein)} / {g(d.carbs)} / {g(d.fat)} g
      </span>
    </div>
  );
}
