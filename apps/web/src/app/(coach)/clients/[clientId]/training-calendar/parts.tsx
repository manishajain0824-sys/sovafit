import Link from 'next/link';
import { useId, type MouseEvent, type ReactNode } from 'react';
import { CALENDAR_VIEWS, weekWorkoutCounts, type CalendarDayState, type CalendarView, type IsoDate, type WorkoutState } from '@caltracker/shared';
import { formatSpan } from '@/components/calendar/format';
import { countText, stateWord } from '@/components/calendar/item-state';
import { cx } from '@/components/ui/cx';
import styles from './training-calendar.module.css';

const VIEW_LABELS: Record<CalendarView, string> = { '1w': '1 week', '2w': '2 weeks', '4w': '4 weeks', month: 'Month' };
const STEP_WORDS: Record<CalendarView, string> = { '1w': 'week', '2w': '2 weeks', '4w': '4 weeks', month: 'month' };

const ICONS = {
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  bed: (
    <>
      <path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5" />
      <circle cx="7" cy="11" r="1.6" />
    </>
  ),
};
/** A line icon as drawn. Decorative: the control or words around it carry the name. */
export function Icon({ name, size = 18, stroke = 2.6 }: { name: keyof typeof ICONS; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  );
}

const MARK_CLASS: Record<CalendarDayState, string | undefined> = {
  done: styles.markDone,
  missed: styles.markMissed,
  planned: styles.markPlanned,
  'in progress': styles.markLive,
  none: styles.markNone,
};
/** A day's mark: a tick, "!", a ring, a ring with a dot or a small dot, and how many workouts when there is more than one. */
export function DayMark({ state, count = 1 }: { state: CalendarDayState; count?: number }) {
  return (
    <span className={cx(styles.mark, MARK_CLASS[state])} data-mark={state} aria-hidden="true">
      {state === 'done' ? <Icon name="check" size={12} stroke={3.4} /> : state === 'missed' ? '!' : null}
      {count > 1 ? <span className={styles.markCount}>{count}</span> : null}
    </span>
  );
}

/** "✓ Done", "Missed" or "In progress". A planned workout has no chip. */
export function StateChip({ state, live }: { state: CalendarDayState; live?: string }) {
  if (state === 'done') {
    return (
      <span className={cx(styles.chip, styles.chipDone)}>
        <Icon name="check" size={12} stroke={3.4} /> Done
      </span>
    );
  }
  if (state === 'missed') return <span className={cx(styles.chip, styles.chipMissed)}>Missed</span>;
  if (state === 'in progress') return <span className={cx(styles.chip, styles.chipLive)}>{live ?? 'In progress'}</span>;
  return null;
}

/**
 * Above the days: Today, ‹ › (one view length back or on) around the dates on screen, and the view switch. Every
 * control is a link with ?view=&from=, so reloading or sharing the address shows the same days, and none scrolls the page.
 */
export function Toolbar({
  view,
  title,
  phoneTitle,
  todayHref,
  prevHref,
  nextHref,
  viewHref,
  onPickView,
  onNavigate,
}: {
  view: CalendarView;
  /** "21 – 27 Dec 2026" or "December 2026". */
  title: string;
  /** The same, shorter where a phone has no room for the years. */
  phoneTitle: string;
  todayHref: string;
  prevHref: string;
  nextHref: string;
  viewHref: (view: CalendarView) => string;
  /** Called when the coach picks a view, so it can be remembered. */
  onPickView: (view: CalendarView) => void;
  /** A plain tap: opens it, or keeps it until a save on its way is done (so never the link itself: data-shell-own). */
  onNavigate: (to: 'today' | 'prev' | 'next' | CalendarView) => void;
}) {
  const tap = (to: 'today' | 'prev' | 'next' | CalendarView) => (e: MouseEvent) => {
    // Opening in a new tab or window leaves this page where it is.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigate(to);
  };
  return (
    <div className={styles.toolbar}>
      <div className={styles.nav}>
        <Link href={todayHref} onClick={tap('today')} scroll={false} prefetch={false} data-shell-own="" className={styles.textButton}>
          Today
        </Link>
        <Link href={prevHref} onClick={tap('prev')} scroll={false} prefetch={false} data-shell-own="" className={styles.iconButton} aria-label={`Previous ${STEP_WORDS[view]}`}>
          <Icon name="left" />
        </Link>
        <h2 className={styles.title} aria-live="polite">
          {title === phoneTitle ? (
            title
          ) : (
            <>
              <span className={styles.phoneOnly}>{phoneTitle}</span>
              <span className={styles.wideOnly}>{title}</span>
            </>
          )}
        </h2>
        <Link href={nextHref} onClick={tap('next')} scroll={false} prefetch={false} data-shell-own="" className={styles.iconButton} aria-label={`Next ${STEP_WORDS[view]}`}>
          <Icon name="right" />
        </Link>
      </div>
      <nav aria-label="Calendar view" className={styles.viewSwitch}>
        {CALENDAR_VIEWS.map((v) => (
          <Link
            key={v}
            href={viewHref(v)}
            scroll={false}
            prefetch={false}
            data-shell-own=""
            className={cx(styles.viewLink, v === view && styles.viewLinkOn)}
            aria-current={v === view ? 'page' : undefined}
            onClick={(e) => {
              onPickView(v);
              tap(v)(e);
            }}
          >
            {VIEW_LABELS[v]}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** What the marks mean, under the page on a phone (wider screens have the words beside the marks). */
export function Legend() {
  const item = (state: CalendarDayState, words = stateWord(state), count = 1): ReactNode => (
    <li key={words} className={count > 1 ? styles.legendTwo : undefined}>
      <DayMark state={state} count={count} />
      {words}
    </li>
  );
  return (
    <ul className={styles.legend} aria-label="What the marks mean">
      {(['done', 'missed', 'in progress', 'planned', 'none'] as const).map((s) => item(s))}
      {item('planned', 'Two workouts', 2)}
    </ul>
  );
}

/** Workouts done of the week the selected day is in, whatever the view. `showRange` names that week. */
export function WeekSummary({ workouts, day, showRange }: { workouts: readonly { date: IsoDate; state: WorkoutState }[]; day: IsoDate; showRange: boolean }) {
  const headingId = useId();
  const week = weekWorkoutCounts(workouts, day);
  const done = `${week.done} of ${countText(week.total, 'workout')} done`;
  const rest = [week.missed > 0 ? `${week.missed} missed` : '', week.planned > 0 ? `${week.planned} planned` : ''].filter(Boolean).join(' · ');
  return (
    <section className={cx(styles.card, styles.summary)} aria-labelledby={headingId} data-testid="week-summary">
      <div className={styles.summaryHead}>
        <h3 id={headingId}>Week summary</h3>
        {week.total > 0 ? <span className={styles.summaryDone}>{done}</span> : null}
      </div>
      {showRange ? <p className={styles.summaryRange}>Week of the selected day · {formatSpan(week.start, week.end)}</p> : null}
      {week.total > 0 ? (
        <>
          <div className={styles.summaryBarRow}>
            <div className={styles.summaryBar} role="img" aria-label={done}>
              <span style={{ width: `${week.percent}%` }} />
            </div>
            <span className={styles.summaryPercent}>{week.percent}%</span>
          </div>
          {rest ? <p className={styles.summaryRest}>{rest}</p> : null}
        </>
      ) : (
        <p className={styles.summaryRest}>Nothing planned this week</p>
      )}
    </section>
  );
}
