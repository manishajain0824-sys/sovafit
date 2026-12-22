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
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  alert: (
    <>
      <path d="M12 4l9 16H3L12 4Z" />
      <path d="M12 10v4.5M12 17.5v.01" />
    </>
  ),
  bars: <path d="M5 20v-8M10 20V5M15 20V9M20 20v-5" />,
  chat: (
    <>
      <path d="M4 5.5h16v11H9.5L5 20.5v-4H4v-11Z" />
      <path d="M8.5 11h.01M12 11h.01M15.5 11h.01" />
    </>
  ),
  flame: <path d="M12 3c.8 3.6 5 5 5 10a5 5 0 0 1-10 0c0-2 .9-3.2 2-4.2.1 1.6.9 2.4 2 2.7C11.5 8.6 11 6 12 3Z" />,
  layers: <path d="M12 3l9 5-9 5-9-5 9-5ZM3 12.5l9 5 9-5M3 16.5l9 5 9-5" />,
  shield: (
    <>
      <path d="M12 3l8 3v6c0 4.4-3.2 7.6-8 9-4.8-1.4-8-4.6-8-9V6l8-3Z" />
      <path d="M8.5 12l2.5 2.5 4.5-5" />
    </>
  ),
  pencil: <path d="M4 20l1-4L16 5l3 3L8 19l-4 1ZM14 7l3 3" />,
  bell: <path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15L6 16ZM10 21h4" />,
  note: <path d="M4 5h16v14H4V5ZM4 9.5h16" />,
  chevron: <path d="M9 5l7 7-7 7" />,
  refresh: <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" />,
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
  /** "Mon". */
  label: string;
  kind: DayKind;
  calories: number;
  below: boolean;
  floor: number;
  /** Training / rest: the scheduled workout's name, or "No workout". */
  sub?: string;
};

/**
 * One day of the week (mockup W1): name, arrow, kcal. The whole tile is the button that opens the day sheet; `onOpen`
 * absent (Training / rest, where the calendar decides) makes it a plain card. Higher = accent border and tint.
 */
export function DayTile({ d, onOpen }: { d: TileData; onOpen?: (() => void) | undefined }) {
  const arrow = d.kind === 'higher' ? 'up' : d.kind === 'lower' ? 'down' : null;
  const aria = `${d.label}, ${DAY_KIND_LABELS[d.kind].toLowerCase()}, ${groupNumber(d.calories)} kcal${d.below ? `, below the ${groupNumber(d.floor)} kcal floor` : ''}${onOpen ? '. Change this day' : ''}`;
  const body = (
    <>
      <b className={styles.tileDay}>{d.label}</b>
      <span className={styles.tileArrow}><Icon name={arrow ?? KIND_ICON[d.kind]} /></span>
      <b className={styles.tileKcal}>{groupNumber(d.calories)}</b>
      {d.sub !== undefined ? <span className={styles.tileSub}>{d.sub}</span> : null}
    </>
  );
  const cls = cx(styles.tile, d.kind === 'higher' && styles.tileHigh, d.below && styles.tileBad);
  return onOpen ? (
    <button type="button" className={cls} aria-label={aria} data-day-kind={d.kind} onClick={onOpen}>
      {body}
    </button>
  ) : (
    <div className={cls} tabIndex={0} aria-label={aria} data-day-kind={d.kind}>
      {body}
    </div>
  );
}
