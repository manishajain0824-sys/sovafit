'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  attentionGroups,
  checkClients,
  compareByLastName,
  formatLogDuration,
  isScanDue,
  prsThisWeek,
  swapStatusNote,
  todayRows,
  weekProgress,
  workoutSwap,
  type HomeClient,
} from '@caltracker/shared';
import { ButtonLink, ListRow, RowList } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import type { HomeData } from '@/lib/coach-home';
import { checkInput } from '@/lib/daily-check';
import {
  attentionCounts,
  attentionEntries,
  attentionRows,
  FILTER_LABEL,
  fixFor,
  isUrgent,
  reasonFlagLine,
  reasonLine,
  isAssessmentReason,
  type AttentionFilter,
  type HomeReason,
} from '@/lib/home-attention';
import { todayAction, todayMenu, todayPill } from '@/lib/home-actions';
import { liveLogByClient, minutesSince, trainingNow, type LiveLog } from '@/lib/home-live';
import { useBrowserToday } from '@/lib/local-today';
import { ClientSearch } from './client-search';
import { RowMenu } from './row-menu';
import { initials } from '@/app/(coach)/clients/avatar';
import { NAV_ICONS } from '@/app/(coach)/nav-icons';
import { FlagIcon } from '@/components/forms/form-icons';
import type { SubmittedForm } from '@/lib/forms';
import type { FlagChangeRow } from '@/lib/flag-changes';
import { HomeSkeleton } from './home-skeleton';
import styles from './home.module.css';
import { useUrlChoice } from '@/lib/url-state';
import { NotificationBell } from '@/app/(coach)/notifications/bell';

/** Needs attention shows this many rows first, then "Show all". */
const SHOWN = 6;
const FILTERS: readonly AttentionFilter[] = ['all', 'assessments', 'missed', 'plan', 'scan'];
export const dayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

const subscribeMinute = (onChange: () => void) => {
  const timer = setInterval(onChange, 60_000);
  return () => clearInterval(timer);
};
const greetingNow = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
/** Morning before 12:00, afternoon before 18:00, evening after, by the browser's clock. */
export function useGreeting(): string {
  return useSyncExternalStore(subscribeMinute, greetingNow, () => 'Hello');
}
/** The current minute (as ms), refreshed every minute, for "32 min" on the Training now cards. */
const minuteNow = () => Math.floor(Date.now() / 60_000) * 60_000;
export function useMinute(): number {
  return useSyncExternalStore(subscribeMinute, minuteNow, () => 0);
}

const fullName = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim() || 'Client';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className={styles.avatar}>
      {initials(name)}
    </span>
  );
}

/** One soft copper card per client training right now; the whole card opens the live view. */
export function LiveCard({ log, client, nowMs }: { log: LiveLog; client: HomeClient; nowMs: number }) {
  const name = fullName(client);
  const pct = log.total === 0 ? 0 : Math.round((log.done / log.total) * 100);
  return (
    <li>
      <Link
        href={`/clients/${client.id}/logs/${log.id}`}
        className={styles.liveCard}
      >
        <span className={styles.liveWho}>
          <Avatar name={name} />
          <span className={styles.who}>
            <span className={styles.name}>{name}</span>
            <span className={styles.liveSub}>
              {log.name} · {log.amrapText ?? `${log.done} of ${log.totalText} sets`} · {minutesSince(log.startedAt, nowMs)} min
            </span>
          </span>
          <span className={styles.liveFoot}>Watch live</span>
        </span>
        {/* An AMRAP-only workout has no sets to fill a bar with. */}
        {log.amrapText ? null : (
          <span className={styles.liveTrack} aria-hidden="true">
            <span className={styles.liveFill} style={{ width: `${pct}%` }} />
          </span>
        )}
      </Link>
    </li>
  );
}

export function HomeView({
  coachFirstName,
  coachId,
  data,
  live,
  formsToReview = [],
  assessments = [],
  flagChanges = [],
  top,
  onStale,
}: {
  coachFirstName: string;
  coachId: string;
  data: HomeData;
  live: LiveLog[];
  /** Forms clients sent that the coach hasn't opened (board QN8), newest first. */
  formsToReview?: SubmittedForm[];
  /** Assessment reasons (AS6), worked out on the server from the cycles. */
  assessments?: { clientId: string; reason: HomeReason }[];
  /** Injuries clients added or changed in the app that the coach hasn't looked at, newest first. */
  flagChanges?: FlagChangeRow[];
  /** Under the greeting: "Run an assessment" and "Pinned forms" (2026-11-28), rendered by the page. */
  top?: ReactNode;
  /** The data is from page load: called when the browser's day changes, to read it again. */
  onStale: () => void;
}) {
  const today = useBrowserToday();
  const greeting = useGreeting();
  const nowMs = useMinute();
  // The picked chip is kept in the address (?needs=), so Back to Home or a reload keeps it.
  const [filter, setFilter] = useUrlChoice<AttentionFilter>('needs', FILTERS, 'all');
  const [showAll, setShowAll] = useState(false);
  // The data is from page load: when the browser's day changes, load it again.
  const lastToday = useRef(today);
  useEffect(() => {
    if (today && lastToday.current && today !== lastToday.current) onStale();
    if (today) lastToday.current = today;
  }, [today, onStale]);
  const searchable = useMemo(() => [...data.clients].sort(compareByLastName), [data.clients]);
  const view = useMemo(() => {
    if (!today) return null;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // Every count covers current clients only.
    const input = checkInput(data, today, timeZone);
    const byId = new Map(input.clients.map((c) => [c.id, c]));
    // Body scans 30+ days: oldest scan (or oldest join, if never scanned) first.
    const lastScanOf = new Map(data.clients.map((c) => [c.id, c.lastScanOn]));
    const scansDue = input.clients
      .filter((c) => isScanDue({ joinedOn: c.joinedOn }, lastScanOf.get(c.id) ?? null, today))
      .map((c) => ({ clientId: c.id, lastScanOn: lastScanOf.get(c.id) ?? null, from: lastScanOf.get(c.id) ?? c.joinedOn }))
      .sort((x, y) => x.from.localeCompare(y.from));
    return {
      today,
      byId,
      newPrs: prsThisWeek(input.prs, new Set(byId.keys()), today, timeZone),
      rows: todayRows(input.workouts, input.clients, today),
      progress: weekProgress(input.workouts, today),
      groups: attentionGroups(checkClients(input)),
      scansDue,
    };
  }, [data, today]);

  if (!today || !view) return <HomeSkeleton />;
  const { byId, rows, progress, newPrs, groups, scansDue } = view;
  const cards = trainingNow(live, new Set(byId.keys()), nowMs);
  const liveByClient = liveLogByClient(live);
  const entries = attentionEntries(groups, scansDue, new Set(cards.map((c) => c.clientId)), formsToReview.filter((f) => byId.has(f.clientId)),
    assessments.filter((a) => byId.has(a.clientId)),
    flagChanges.flatMap((f) => {
      const c = byId.get(f.clientId);
      return c ? [{ ...f, firstName: c.firstName.trim() || 'Client' }] : [];
    }),
  );
  const counts = attentionCounts(entries);
  // A chip whose count drops to 0 (after a live refresh) disappears: fall back to All.
  const active: AttentionFilter = counts[filter] > 0 ? filter : 'all';
  const attention = attentionRows(entries, active);
  const shown = showAll ? attention : attention.slice(0, SHOWN);
  const todayClients = new Set(rows.map((r) => r.client.id)).size;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        {/* iPhone and iPad: the bell, top right of the greeting (desktop has it in the menu). */}
        <span className={styles.bellSlot}>
          <NotificationBell placement="phone" />
        </span>
        <div className={styles.headText}>
          <p className={styles.date}>{dayFormat.format(new Date(`${today}T00:00:00Z`))}</p>
          <h1 className={styles.title}>{greeting}{coachFirstName ? `, ${coachFirstName}` : ''}</h1>
          <p className={styles.stats}>
            This week: <b>{progress.done} of {progress.planned}</b> workouts done · <b>{newPrs}</b> new {newPrs === 1 ? 'PR' : 'PRs'} ·{' '}
            <b>{byId.size}</b> {byId.size === 1 ? 'client' : 'clients'}
          </p>
        </div>
        <ClientSearch clients={searchable} />
      </header>

      {top}

      {cards.length > 0 ? (
        // iPhone: someone training comes first, above Run an assessment and Pinned forms (CSS order, home.module.css).
        <section aria-labelledby="training-now-heading" className={cx(styles.section, styles.liveSection)}>
          <h2 id="training-now-heading" className={styles.sectionHeading}>
            <span className={styles.liveDot} aria-hidden="true" />
            Training now
          </h2>
          <ul className={styles.liveGrid}>
            {cards.map((l) => <LiveCard key={l.id} log={l} client={byId.get(l.clientId)!} nowMs={nowMs} />)}
          </ul>
        </section>
      ) : null}

      {/* Nothing today: Today is one line on top and Needs attention gets the full width (cards in a grid when wide). */}
      <div className={cx(styles.columns, rows.length === 0 && styles.columnsQuiet)}>
        <section id="today" tabIndex={-1} aria-labelledby="today-heading" className={styles.section}>
          <h2 id="today-heading" className={styles.sectionHeading}>
            Today <span className={styles.count}>{plural(todayClients, 'client', 'clients')}</span>
          </h2>
          {rows.length === 0 ? (
            <p className={styles.empty}>
              No workouts planned for today. <Link href="/programs" className="tap-inline">Plan workouts in Programs</Link>
            </p>
          ) : (
            <>
              <ul className={styles.todayList}>
                {rows.map((r) => {
                  const name = fullName(r.client);
                  const action = todayAction(r, coachId, liveByClient.get(r.client.id));
                  const pill = todayPill(r, coachId);
                  const swap = workoutSwap(r.workout);
                  const sub = r.status.kind === 'done' ? `${r.workout.name} · ${formatLogDuration(r.status.durationS)}` : r.workout.name;
                  // Swapped (Swap today's workout): the Training tab's "Client swapped to B" on a line of its own, never
                  // cut short (on a phone the status pill is hidden, so this line carries the swap).
                  const swapLine = swap ? swapStatusNote(swap, today, today).line : null;
                  return (
                    <li key={r.workout.id} className={styles.todayRow} data-today-row="">
                      <Avatar name={name} />
                      <span className={styles.who}>
                        <span className={styles.name} title={name}>{name}</span>
                        <span className={styles.sub} title={sub}>{sub}</span>
                        {swapLine ? <span className={styles.subSwap}>{swapLine}</span> : null}
                      </span>
                      <span className={cx(styles.pill, styles[`pill-${pill.tone}`])}>{pill.label}</span>
                      <Link
                        href={action.href}
                        // Loading ahead ran the logger's title and the coach layout on the server for every row.
                        prefetch={false}
                        className={cx(styles.action, styles[`action-${action.style}`])}
                        aria-label={`${action.label}: ${name}, ${r.workout.name}`}
                        data-primary=""
                      >
                        {action.label}
                      </Link>
                      <RowMenu name={name} items={todayMenu(r.client.id)} />
                    </li>
                  );
                })}
              </ul>
              {/* A hint for screen readers only (sighted coaches see the ⋯ buttons). */}
              <p className={styles.srOnly}>Each row&apos;s ⋯ has Message, Assign and Open client.</p>
            </>
          )}
        </section>

        <section aria-label="Needs attention" className={styles.section}>
          <h2 id="attention-heading" className={styles.sectionHeading}>
            Needs attention {counts.all > 0 ? <span className={styles.count}>{counts.all}</span> : null}
          </h2>
          {entries.length === 0 ? (
            <p className={styles.empty}>Everyone&apos;s on track.</p>
          ) : (
            <>
              <div className={styles.filters} role="group" aria-label="Filter Needs attention">
                {FILTERS.filter((f) => counts[f] > 0).map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={active === f}
                    className={styles.filter}
                    onClick={() => {
                      setFilter(f);
                      setShowAll(false);
                    }}
                  >
                    <span className={styles.filterPill}>{FILTER_LABEL[f]} {counts[f]}</span>
                  </button>
                ))}
              </div>
              <RowList aria-label="Clients who need attention" className={styles.attentionList}>
                {shown.map(({ clientId, reason, more }) => {
                  const c = byId.get(clientId);
                  if (!c) return null;
                  const name = fullName(c);
                  const fix = fixFor(reason, clientId, name);
                  return (
                    <ListRow
                      key={clientId}
                      href={`/clients/${clientId}`}
                      title={name}
                      leading={<Avatar name={name} />}
                      meta={
                        <span className={cx(styles.reason, isUrgent(reason) && styles.reasonUrgent)}>
                          {isAssessmentReason(reason) ? <span className={styles.reasonIcon}>{NAV_ICONS.assessments}</span> : null}
                          {reasonLine(reason, today)}
                          {more > 0 ? <span className={styles.more}> +{more} more</span> : null}
                          {reasonFlagLine(reason) ? (
                            <span className={styles.reasonFlag}>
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
              {attention.length > SHOWN && !showAll ? (
                <button type="button" className={styles.showAll} onClick={() => setShowAll(true)}>
                  Show all {attention.length}
                </button>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
