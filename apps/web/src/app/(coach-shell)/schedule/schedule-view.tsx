'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { addDays, localToday } from '@caltracker/shared';
import { PageHeader } from '@/components/ui';
import { loadHomeData, type HomeData } from '@/lib/coach-home';
import { useCoach } from '@/lib/coach-gate/use-coach';
import { loadExerciseCounts, loadPausedIds } from '@/lib/home-v2/data';
import { lastMinutesByWorkout, scheduleDays, UPCOMING_DAYS } from '@/lib/home-v2/upcoming';
import { useBrowserToday } from '@/lib/local-today';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ListSkeleton } from '../shell-skeleton';
import styles from './schedule.module.css';

type Loaded = { data: HomeData; counts: Map<string, number>; paused: Set<string> };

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
    Promise.all([loadHomeData(supabase, coach.workspaceId, localToday('UTC'), 30, { backDays: 0, aheadDays: UPCOMING_DAYS }), loadPausedIds(supabase, coach.workspaceId)])
      .then(async ([data, paused]) => {
        // Counts only for the days listed (today's UTC date less a day covers every time zone).
        const ids = data.workouts.filter((w) => w.scheduledOn >= from && !paused.has(w.clientId)).map((w) => w.id);
        return { data, paused, counts: await loadExerciseCounts(supabase, ids).catch(() => new Map<string, number>()) };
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

  return (
    <div className={styles.page}>
      <PageHeader title="Schedule" back={{ href: '/home', label: 'Home' }} subtitle="Planned workouts, next 7 days" />
      {days.map((d) => (
        <section key={d.date} aria-labelledby={`day-${d.date}`} className={styles.day} data-schedule-day={d.date}>
          <h2 id={`day-${d.date}`} className={styles.dayHeading}>
            {d.label}
            {d.rows.length > 0 ? (
              <>
                {' '}
                <span className={styles.count} aria-hidden="true">
                  {d.rows.length}
                </span>
                <span className={styles.srOnly}>, {d.rows.length === 1 ? '1 workout' : `${d.rows.length} workouts`}</span>
              </>
            ) : null}
          </h2>
          {d.rows.length === 0 ? (
            <p className={styles.empty}>Nothing planned.</p>
          ) : (
            <ul className={styles.list}>
              {d.rows.map((r) => (
                <li key={r.workoutId}>
                  <Link href={`/clients/${r.clientId}/training`} className={styles.row}>
                    <span className={styles.who}>
                      <span className={styles.name}>
                        {r.clientName}
                        {r.next ? <span className={styles.next}>Next</span> : null}
                      </span>
                      <span className={styles.sub}>
                        {[r.name, r.swappedFrom ? `swapped from ${r.swappedFrom}` : null, r.exercises !== null ? `${r.exercises} ${r.exercises === 1 ? 'exercise' : 'exercises'}` : null, r.lastMinutes !== null ? `~${r.lastMinutes} min last time` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <span className={r.done ? styles.done : styles.status}>{r.done ? 'Done' : r.status.kind === 'training' ? 'Training' : 'Planned'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
