'use client';

import { notFound, usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  awardHasPrs,
  completedSetCount,
  formatLogDuration,
  formatLogVolume,
  isLoggedByCoach,
  isPlannedLog,
  logDurationS,
  logVolumeKg,
} from '@caltracker/shared';
import { LocalDateTime } from '@/app/(coach-shell)/activity/local-date-time';
import { LocalDate } from '@/app/(coach)/workouts/local-date';
import { ParentBackLink } from '@/components/back-link';
import { LiveRefresh } from '@/components/live-refresh';
import { TrainingNowHost } from '@/components/training-now/training-now-host';
import { ButtonLink, Chip, MountainPage } from '@/components/ui';
import { WeightEachProvider } from '@/components/weight-each';
import { useCoach } from '@/lib/coach-gate/use-coach';
import { loadLogPage, type LogPage } from '@/lib/log-page-data';
import { logShellRoute } from '@/lib/log-shell-paths';
import { ShellReloadProvider } from '@/lib/page-refresh';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ListSkeleton } from '../shell-skeleton';
import { AwardKickoff } from './award-kickoff';
import { ChangedChip } from './changed-chip';
import { Comments } from './comments';
import { CorrectForm } from './correct-form';
import { ClientNote } from './planned-vs-actual';
import styles from './log.module.css';

type Loaded = { path: string; page: LogPage; at: number };

/**
 * One logged workout, read in the browser (lib/log-page-data.ts) and kept live like the server page was. The ids come
 * from the address (lib/log-shell-paths.ts): the shell is built once for every log.
 */
export function LogShell() {
  const coach = useCoach();
  const pathname = usePathname();
  const params = useSearchParams();
  const ids = logShellRoute(pathname);
  const award = params.get('award');
  // A new address reads the page again: another log, the ?award=1 a finished session opens with (and its removal), or
  // ?with= appearing or going (a Training now tab picked, or dropped when its workout ended). Which tab ?with= names is
  // left out: switching between tabs writes it for a reload, and must not read everything again.
  const key = `${pathname}?award=${award ?? ''}&with=${params.has('with') ? 1 : 0}`;
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // The read that failed, with the address it was for: a failure on one log must not stop the next one from showing.
  const [failed, setFailed] = useState<{ path: string; error: Error } | null>(null);
  const [reloads, setReloads] = useState(0);
  // Callers waiting for a reload (useAfterAction): settled when the next read lands or fails.
  const waiting = useRef<(() => void)[]>([]);
  const reload = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        setReloads((n) => n + 1);
      }),
    [],
  );

  useEffect(() => {
    if (!ids) return;
    let active = true;
    const at = Date.now();
    // ?with= (the Training now tab on screen) only matters when the page loads: switching tabs writes it to the
    // address for a reload, and must not read everything again (so it is not in `key`).
    const switchedTo = new URLSearchParams(window.location.search).get('with');
    const settle = () => {
      for (const resolve of waiting.current.splice(0)) resolve();
    };
    loadLogPage(supabase, coach, { ...ids, switchedTo }).then(
      (page) => {
        if (!active) return;
        setFailed(null);
        setLoaded({ path: pathname, page, at });
        settle();
      },
      (e: unknown) => {
        if (!active) return;
        setFailed({ path: pathname, error: e instanceof Error ? e : new Error(String(e)) });
        settle();
      },
    );
    return () => {
      active = false;
    };
    // ids and pathname are what `key` holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, coach, key, reloads]);

  const title = loaded?.page.kind === 'not-found' ? 'Not found' : loaded?.page.title;
  useEffect(() => {
    if (title) document.title = `${title} · Sovafit`;
  }, [title]);

  if (!ids) notFound();
  // As on the server page: a load of this address that fails shows the coach site's error page
  // (app/(coach-shell)/error.tsx) when nothing of this log is on screen yet (the first load, or another log's). A reload
  // of the same log that fails (live update, after a save) keeps what is on screen, as router.refresh() did, and a
  // failure left over from another log's address never stops this one from showing.
  if (failed && failed.path === pathname && (!loaded || loaded.path !== pathname)) throw failed.error;
  // Another log shows the skeleton; a live refresh or the award's reload keeps what's on screen until the new data lands.
  if (!loaded || loaded.path !== pathname) return <ListSkeleton />;
  const { page, at } = loaded;
  if (page.kind === 'not-found') notFound();

  return <ShellReloadProvider value={reload}>{page.kind === 'live' ? <Live page={page} at={at} /> : <Log page={page} at={at} awardNow={award === '1'} startEditing={params.get('edit') === '1'} />}</ShellReloadProvider>;
}

function Live({ page, at }: { page: Extract<LogPage, { kind: 'live' }>; at: number }) {
  const coach = useCoach();
  return (
    <WeightEachProvider ids={page.eachIds}>
      <TrainingNowHost
        panes={page.now.panes}
        inProgressIds={page.now.inProgressIds}
        activeLogId={page.activeLogId}
        workspaceId={coach.workspaceId}
        units={coach.unitPrefs}
        renderedAt={at}
        coachId={coach.userId}
      />
    </WeightEachProvider>
  );
}

function Log({ page, at, awardNow, startEditing }: { page: Extract<LogPage, { kind: 'log' }>; at: number; awardNow: boolean; startEditing: boolean }) {
  const { unitPrefs: units } = useCoach();
  const { client, log, correctedAt } = page;
  const byCoach = isLoggedByCoach({ loggedBy: page.loggedBy, clientId: client.id });
  const sets = completedSetCount(log);
  const volumeKg = logVolumeKg(log);

  return (
    <MountainPage>
    <div className={styles.page}>
      {/* Just finished here as a session: award it (only a finished log, and only once). */}
      {awardNow && log.status === 'completed' ? <AwardKickoff logId={log.id} /> : null}
      <ParentBackLink href={`/clients/${client.id}/training`} label={client.name} />
      <header className={styles.titleBlock}>
        <h1 className={styles.title}>{log.name}</h1>
        <p className={styles.caption}>
          {client.name}
          {client.removedAt ? ' (past client)' : ''}
        </p>
        <ul className={styles.facts}>
          <li>
            Started <LocalDateTime iso={log.startedAt} />
          </li>
          {log.finishedAt ? (
            <li>
              Finished <LocalDateTime iso={log.finishedAt} />
            </li>
          ) : null}
          <li>{formatLogDuration(logDurationS(log))}</li>
          <li>{sets} {sets === 1 ? 'set' : 'sets'}</li>
          {volumeKg > 0 ? <li>{formatLogVolume(volumeKg, units)}</li> : null}
        </ul>
        <div className={styles.chips}>
          {log.status !== 'completed' ? <Chip>{log.status === 'in_progress' ? 'In progress' : 'Discarded'}</Chip> : null}
          {awardHasPrs(page.awardResult) ? <Chip tone="achievement">PR</Chip> : null}
          {log.autoFinished ? <Chip tone="warning">Auto-finished</Chip> : null}
          {byCoach ? <Chip tone="info">Logged by coach</Chip> : null}
          {isPlannedLog(log) ? null : <Chip>Unplanned</Chip>}
          {correctedAt ? (
            <Chip tone="info">
              Edited by coach · <LocalDate iso={correctedAt} />
            </Chip>
          ) : null}
          {/* Last: its list opens on a row of its own under the tags. */}
          {page.changes ? <ChangedChip changes={page.changes} /> : null}
        </div>
        {log.status === 'in_progress' && page.plannedWorkoutId ? (
          <ButtonLink href={`/clients/${client.id}/log/${page.plannedWorkoutId}`} variant="secondary" className={styles.openSession}>
            {byCoach ? 'Continue the session' : 'Watch or take over'}
          </ButtonLink>
        ) : null}
        <ClientNote text={log.notes} {...(byCoach ? { label: 'Session note', caption: 'Session note' } : { label: "Client's note on this workout" })} />
      </header>

      <WeightEachProvider ids={page.eachIds}>
        <CorrectForm log={log} units={units} swappedFrom={page.swappedFrom} byCoach={byCoach} canCorrect={log.status === 'completed'} startEditing={startEditing} />
      </WeightEachProvider>
      <Comments logId={log.id} clientName={client.name} comments={page.comments} />
      <LiveRefresh on={[{ table: 'workout_logs', filter: `id=eq.${log.id}` }, { table: 'awards', filter: `log_id=eq.${log.id}` }]} renderedAt={at} />
    </div>
    </MountainPage>
  );
}
