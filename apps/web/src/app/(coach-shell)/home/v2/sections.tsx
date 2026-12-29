'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import type { HomeClient, IsoDate, TodayRow } from '@caltracker/shared';
import { ButtonLink, ListRow, RowList } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { initials } from '@/app/(coach)/clients/avatar';
import { NAV_ICONS } from '@/app/(coach)/nav-icons';
import { FlagIcon } from '@/components/forms/form-icons';
import { todayAction } from '@/lib/home-actions';
import {
  FILTER_LABEL,
  attentionRows,
  fixFor,
  isAssessmentReason,
  isUrgent,
  reasonFlagLine,
  reasonLine,
  type AttentionEntry,
  type AttentionFilter,
} from '@/lib/home-attention';
import type { ClientLiveLog } from '@/lib/home-live';
import type { ActivityItem, ActivityKind } from '@/lib/home-v2/activity';
import type { UpcomingRow } from '@/lib/home-v2/upcoming';
import home from '../home.module.css';
import styles from './v2.module.css';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className={home.avatar}>
      {initials(name)}
    </span>
  );
}

const svg = (d: string) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const ADD_CLIENT = svg('M15 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M19 8v6M22 11h-6');

/** Quick actions: Add client (the Clients page's invite window) and New workout (the workout builder). */
export function QuickActions() {
  return (
    <div className={styles.quick}>
      <Link href="/clients?sheet=invite" className={styles.quickAction}>
        {ADD_CLIENT}
        Add client
      </Link>
      <Link href="/workouts/new" className={styles.quickAction}>
        {NAV_ICONS.workouts}
        New workout
      </Link>
    </div>
  );
}

/** Where an Upcoming workouts row goes: the client's workout page (view, edit; swap from its ⋯ on Training). */
export const upcomingHref = (r: Pick<UpcomingRow, 'clientId' | 'workoutId'>) => `/clients/${r.clientId}/workouts/${r.workoutId}`;

/** Upcoming workouts: day label, client, workout · N exercises · about N minutes last time, Next; today's rows keep their action. */
export function UpcomingList({
  rows,
  today,
  coachId,
  liveByClient,
}: {
  /** null while Home is still loading: a quiet placeholder, never the empty message. */
  rows: UpcomingRow[] | null;
  today: Map<string, TodayRow>;
  coachId: string;
  liveByClient: Map<string, ClientLiveLog>;
}) {
  if (!rows) return <div className={cx(home.skeleton, home.skeletonBar)} role="status" aria-busy="true" aria-label="Loading" />;
  if (rows.length === 0) {
    return (
      <p className={home.empty}>
        No workouts planned for the next 7 days. <Link href="/programs" className="tap-inline">Plan workouts in Programs</Link>
      </p>
    );
  }
  return (
    <ul className={styles.list} aria-label="Upcoming workouts">
      {rows.map((r) => {
        const todayRow = today.get(r.workoutId);
        const action = todayRow ? todayAction(todayRow, coachId, liveByClient.get(r.clientId)) : null;
        const sub = [r.name, r.swappedFrom ? `swapped from ${r.swappedFrom}` : null, r.exercises !== null ? plural(r.exercises, 'exercise', 'exercises') : null, r.lastMinutes !== null ? `about ${r.lastMinutes} ${r.lastMinutes === 1 ? 'minute' : 'minutes'} last time` : null]
          .filter(Boolean)
          .join(' · ');
        return (
          <li key={r.workoutId} className={styles.upRow} data-upcoming-row={r.workoutId}>
            <span className={cx(styles.dayChip, r.dayLabel === 'Today' && styles.dayToday)}>{r.dayLabel}</span>
            {/* The row opens the workout (#5): its page to view or edit (a done one redirects to its log). */}
            <Link href={upcomingHref(r)} prefetch={false} className={cx(styles.upWho, styles.upLink)}>
              <span className={styles.upName}>
                <span title={r.clientName}>{r.clientName}</span>
                {r.next ? <span className={styles.next}>Next</span> : null}
              </span>
              <span className={styles.upSub}>{sub}</span>
            </Link>
            {action ? (
              <Link href={action.href} prefetch={false} className={cx(home.action, home[`action-${action.style}`])} aria-label={`${action.label}: ${r.clientName}, ${r.name}`}>
                {action.label === 'Log session' ? (
                  <>
                    <span className={styles.longLabel}>Log session</span>
                    <span className={styles.shortLabel}>Log</span>
                  </>
                ) : (
                  action.label
                )}
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Needs attention shows this many rows first; "View all N ›" in its heading shows the rest. */
export const ATTENTION_SHOWN = 4;
export const ATTENTION_FILTERS: readonly AttentionFilter[] = ['all', 'assessments', 'missed', 'forms', 'plan', 'scan'];

/** The chip in effect (a chip with nothing left in it falls back to All) and its rows. */
export function attentionView(entries: AttentionEntry[], counts: Record<AttentionFilter, number>, filter: AttentionFilter) {
  const active: AttentionFilter = counts[filter] > 0 ? filter : 'all';
  return { active, rows: attentionRows(entries, active) };
}

/** Needs attention: the chips (only those with something in them) and the rows, as on today's Home. */
export function AttentionBody({
  entries,
  counts,
  byId,
  today,
  filter,
  onFilter,
  showAll,
}: {
  entries: AttentionEntry[];
  counts: Record<AttentionFilter, number>;
  byId: Map<string, HomeClient>;
  today: IsoDate;
  filter: AttentionFilter;
  /** A chip was picked (the list goes back to its first rows). */
  onFilter: (f: AttentionFilter) => void;
  showAll: boolean;
}) {
  // "View all N" disappears once pressed: keyboard focus moves to the first row it revealed instead of falling to the page.
  const wrap = useRef<HTMLDivElement>(null);
  const wasAll = useRef(showAll);
  useEffect(() => {
    if (showAll && !wasAll.current) wrap.current?.querySelectorAll('li')[ATTENTION_SHOWN]?.querySelector<HTMLElement>('a[href]')?.focus();
    wasAll.current = showAll;
  }, [showAll]);
  if (entries.length === 0) return <p className={home.empty}>Everyone&apos;s on track.</p>;
  const { active, rows } = attentionView(entries, counts, filter);
  const shown = showAll ? rows : rows.slice(0, ATTENTION_SHOWN);
  return (
    <div className={styles.attention} ref={wrap}>
      <div className={home.filters} role="group" aria-label="Filter Needs attention">
        {ATTENTION_FILTERS.filter((f) => counts[f] > 0).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={active === f}
            className={home.filter}
            onClick={() => onFilter(f)}
          >
            <span className={home.filterPill}>
              {FILTER_LABEL[f]} {counts[f]}
            </span>
          </button>
        ))}
      </div>
      <RowList aria-label="Clients who need attention" className={cx(home.attentionList, styles.flatList)}>
        {shown.map(({ clientId, reason, more }) => {
          const c = byId.get(clientId);
          if (!c) return null;
          const name = `${c.firstName} ${c.lastName}`.trim() || 'Client';
          const fix = fixFor(reason, clientId, name);
          return (
            <ListRow
              key={clientId}
              href={`/clients/${clientId}`}
              title={name}
              leading={<Avatar name={name} />}
              meta={
                <span className={cx(home.reason, isUrgent(reason) && home.reasonUrgent)}>
                  {isAssessmentReason(reason) ? <span className={home.reasonIcon}>{NAV_ICONS.assessments}</span> : null}
                  {reasonLine(reason, today)}
                  {more > 0 ? <span className={home.more}> +{more} more</span> : null}
                  {reasonFlagLine(reason) ? (
                    <span className={home.reasonFlag}>
                      <FlagIcon size={12} />
                      {reasonFlagLine(reason)}
                    </span>
                  ) : null}
                </span>
              }
              action={
                <ButtonLink href={fix.href} variant="quiet" size="compact" aria-label={fix.ariaLabel}>
                  {fix.label}
                </ButtonLink>
              }
            />
          );
        })}
      </RowList>
    </div>
  );
}

const ACTIVITY_ICON: Record<ActivityKind, React.ReactNode> = {
  workout: NAV_ICONS.workouts,
  pr: svg('M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4'),
  assessment: NAV_ICONS.assessments,
  form: svg('M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4'),
};

/** Recent activity: the newest few things clients did. */
export function ActivityList({ items, failed }: { items: ActivityItem[]; failed: boolean }) {
  if (items.length === 0) return <p className={home.empty}>{failed ? 'Couldn’t load recent activity.' : 'Nothing yet. Finished workouts, PRs and returned forms show up here.'}</p>;
  return (
    <ul className={styles.list} aria-label="Recent activity">
      {items.map((i) => (
        <li key={i.key}>
          <Link href={i.href} className={styles.actRow}>
            <span className={styles.actIcon}>{ACTIVITY_ICON[i.kind]}</span>
            <span className={styles.actText}>{i.text}</span>
            <span className={styles.actWhen}>{i.when}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
