'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { addDays, localToday, todayRows } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import { checkInput } from '@/lib/daily-check';
import { todayAction } from '@/lib/home-actions';
import { MountainPage, PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { loadHomeData, type HomeData } from '@/lib/coach-home';
import { liveLogByClient, loadLiveLogs, type ClientLiveLog } from '@/lib/home-live';
import { useCoach } from '@/lib/coach-gate/use-coach';
import { loadExerciseCounts, loadPausedIds } from '@/lib/home-v2/data';
import { lastMinutesByWorkout, scheduleDays, scheduleHeading, UPCOMING_DAYS } from '@/lib/home-v2/upcoming';
import { useBrowserToday } from '@/lib/local-today';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ListSkeleton } from '../shell-skeleton';
import home from '../home/home.module.css';
import styles from './schedule.module.css';

type Loaded = { data: HomeData; counts: Map<string, number>; paused: Set<string>; live: Map<string, ClientLiveLog> };

/** The next 7 days of planned workouts, by day, read in the browser with the coach's own token. */
export function ScheduleView() {
  const coach = useCoach();
  const today = useBrowserToday();
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;
    // UTC's day, a day either side, covers any browser time zone (as Home reads it).
    const from = addDays(localToday('UTC'), -1);
    Promise.all([
      loadHomeData(supabase, coach.workspaceId, localToday('UTC'), 30, { backDays: 0, aheadDays: UPCOMING_DAYS }),
      loadPausedIds(supabase, coach.workspaceId),
      // Workouts in progress: a client already training another workout gets Watch live / Continue, as on Home.
      loadLiveLogs(supabase, coach.workspaceId),
    ])
      .then(async ([data, paused, liveLogs]) => {
        // Counts only for the days listed (today's UTC date less a day covers every time zone).
        const ids = data.workouts.filter((w) => w.scheduledOn >= from && !paused.has(w.clientId)).map((w) => w.id);
        return { data, paused, live: liveLogByClient(liveLogs), counts: await loadExerciseCounts(supabase, ids).catch(() => new Map<string, number>()) };
      })
      .then(
        (l) => active && setLoaded(l),
        (e: unknown) => active && setFailed(e instanceof Error ? e : new Error(String(e))),
      );
    return () => {
      active = false;
    };
  }, [supabase, coach.workspaceId]);

  if (failed) throw failed;
  if (!loaded || !today) return <ListSkeleton />;
  const days = scheduleDays({
    workouts: loaded.data.workouts,
    // Paused clients (billing) are left out, as in the overview.
    clients: loaded.data.clients.filter((c) => !loaded.paused.has(c.id)),
    lastMinutes: lastMinutesByWorkout(loaded.data.recentLogs ?? []),
    exerciseCounts: loaded.counts,
    today,
  });
  // Today's rows keep Home's action (Log session, Continue, Watch, View).
  const input = checkInput(loaded.data, today, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const todayById = new Map(todayRows(input.workouts, input.clients, today).map((r) => [r.workout.id, r]));

  return (
    <MountainPage>
    <div className={styles.page}>
      <PageHeader title="Schedule" back={{ href: '/home', label: 'Home' }} subtitle="Planned workouts, next 7 days" action={<NotificationBell placement="phone" />} />
      {days.map((d) => (
        <section key={d.date} aria-labelledby={`day-${d.date}`} className={styles.day} data-schedule-day={d.date}>
          {(() => {
            const h = scheduleHeading(d.date, today, d.rows.length);
            return (
              <h2 id={`day-${d.date}`} className={styles.dayHeading}>
                {h.day}
                {h.count ? <span className={styles.count}> · {h.count}</span> : null}
              </h2>
            );
          })()}
          {d.rows.length === 0 ? (
            <p className={styles.empty}>Nothing planned.</p>
          ) : (
            <ul className={styles.list}>
              {d.rows.map((r) => {
                const todayRow = todayById.get(r.workoutId);
                const action = todayRow ? todayAction(todayRow, coach.userId, loaded.live.get(r.clientId)) : null;
                return (
                <li key={r.workoutId} className={styles.row}>
                  <Link href={`/clients/${r.clientId}/training`} className={styles.rowLink}>
                    <span className={styles.who}>
                      <span className={styles.name}>
                        {r.clientName}
                        {r.next ? <span className={styles.next}>Next</span> : null}
                      </span>
                      <span className={styles.sub}>
                        {[r.name, r.swappedFrom ? `swapped from ${r.swappedFrom}` : null, r.exercises !== null ? `${r.exercises} ${r.exercises === 1 ? 'exercise' : 'exercises'}` : null, r.lastMinutes !== null ? `about ${r.lastMinutes} ${r.lastMinutes === 1 ? 'minute' : 'minutes'} last time` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    {r.done ? (
                      <span className={styles.done}>Done</span>
                    ) : r.status.kind === 'training' ? (
                      <span className={styles.training}>
                        <span className={styles.liveDot} aria-hidden="true" />
                        Training
                      </span>
                    ) : (
                      <span className={styles.status}>Planned</span>
                    )}
                  </Link>
                  {action ? (
                    <Link href={action.href} className={cx(home.action, home[`action-${action.style}`])} aria-label={`${action.label}: ${r.clientName}, ${r.name}`}>
                      {action.label}
                    </Link>
                  ) : null}
                </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
    </MountainPage>
  );
}
