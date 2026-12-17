'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { ButtonLink, MountainPage, PageHeader } from '@/components/ui';
import { LiveRefresh } from '@/components/live-refresh';
import { activityHref, activityQuery, loadActivity, type ActivityData } from '@/lib/activity-data';
import { useCoach } from '@/lib/coach-gate/use-coach';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ListSkeleton } from '../shell-skeleton';
import { ActivityFeed } from './activity-feed';
import { ClientFilter } from './client-filter';
import styles from './activity.module.css';
import { NotificationBell } from '@/app/(coach)/notifications/bell';

type Loaded = { key: string; data: ActivityData; at: number };

/** A plain click on a pager link changes the address in place (useSearchParams follows); other clicks are left alone. */
function shallow(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  window.history.pushState(null, '', href);
  window.scrollTo(0, 0);
}

/** The feed, filter and pager, read in the browser (lib/activity-data.ts) and kept live like the server page was. */
export function ActivityView() {
  const coach = useCoach();
  const params = useSearchParams();
  const { clientFilter, pageNumber } = activityQuery(params);
  const key = `${clientFilter ?? ''}:${pageNumber}`;
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((n) => n + 1), []);

  useEffect(() => {
    let active = true;
    const at = Date.now();
    loadActivity(supabase, coach, { clientFilter, pageNumber }).then(
      (data) => {
        if (!active) return;
        setFailed(null);
        setLoaded({ key, data, at });
      },
      (e: unknown) => active && setFailed(e instanceof Error ? e : new Error(String(e))),
    );
    return () => {
      active = false;
    };
  }, [supabase, coach, clientFilter, pageNumber, key, reloads]);

  // As on the server page: a load that fails shows the coach site's error page (app/(coach-shell)/error.tsx).
  if (failed) throw failed;
  // A new filter or page shows the skeleton; a live refresh of the same one keeps the old rows until the new ones land.
  if (!loaded || loaded.key !== key) return <ListSkeleton />;
  const { rows, options, toReview, hasNext } = loaded.data;

  return (
    <MountainPage>
    <div className={styles.page}>
      <PageHeader title="Activity" action={<NotificationBell placement="phone" />} subtitle={toReview > 0 ? `${toReview} to review` : 'All caught up'} />
      <ClientFilter clients={options} selectedId={clientFilter} />

      {rows.length === 0 ? (
        <p className={styles.empty}>
          {pageNumber > 1
            ? 'Nothing on this page.'
            : clientFilter
              ? 'No finished workouts for this client yet.'
              : 'No finished workouts yet. They show up here as soon as a client finishes one.'}
        </p>
      ) : (
        <ActivityFeed rows={rows} now={new Date(loaded.at).toISOString()} />
      )}

      {pageNumber > 1 || hasNext ? (
        <nav aria-label="Pages" className={styles.pager}>
          {pageNumber > 1 ? (
            <ButtonLink
              href={activityHref(clientFilter, pageNumber - 1)}
              onClick={(e) => shallow(e, activityHref(clientFilter, pageNumber - 1))}
              variant="secondary"
              size="compact"
              phSafe
            >
              Newer
            </ButtonLink>
          ) : null}
          <span className={styles.caption}>Page {pageNumber}</span>
          {hasNext ? (
            <ButtonLink
              href={activityHref(clientFilter, pageNumber + 1)}
              onClick={(e) => shallow(e, activityHref(clientFilter, pageNumber + 1))}
              variant="secondary"
              size="compact"
              phSafe
            >
              Older
            </ButtonLink>
          ) : null}
        </nav>
      ) : null}
      <LiveRefresh
        on={[
          { table: 'workout_logs', filter: `workspace_id=eq.${coach.workspaceId}` },
          { table: 'awards', filter: `workspace_id=eq.${coach.workspaceId}` },
        ]}
        renderedAt={loaded.at}
        maxWaitMs={8000}
        onRefresh={reload}
      />
    </div>
    </MountainPage>
  );
}
