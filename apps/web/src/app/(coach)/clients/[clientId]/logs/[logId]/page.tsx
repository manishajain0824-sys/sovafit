import type { Metadata } from 'next';
import { WeightEachProvider } from '@/components/weight-each';
import { loadEachExerciseIds } from '@/lib/weight-each';
import { logPageTitle } from '@/lib/page-titles';
import { ParentBackLink } from '@/components/back-link';
import { notFound } from 'next/navigation';
import {
  WORKOUT_TREE_SELECT,
  awardHasPrs,
  completedSetCount,
  formatLogDuration,
  formatLogVolume,
  isChanged,
  isLoggedByCoach,
  isPlannedLog,
  linkedPlanExerciseIds,
  logDurationS,
  logVolumeKg,
  planChanges,
  planChangesLine,
  workoutRowToDoc,
  type WorkoutTreeRow,
} from '@caltracker/shared';
import { LocalDateTime } from '@/app/(coach-shell)/activity/local-date-time';
import { LocalDate } from '@/app/(coach)/workouts/local-date';
import { ButtonLink, Chip } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { getClient, getLog } from '@/lib/page-data';
import { createServerSupabase } from '@/lib/supabase/server';
import { AwardKickoff } from './award-kickoff';
import { Comments, type CommentView } from './comments';
import { CorrectForm } from './correct-form';
import { ClientNote } from './planned-vs-actual';
import styles from './log.module.css';
import { LiveRefresh } from '@/components/live-refresh';
import { renderTime } from '@/lib/live-refresh';
import { TrainingNowHost } from '@/components/training-now/training-now-host';
import { loadTrainingNow, pickActivePane } from '@/lib/training-now';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string; logId: string }> }): Promise<Metadata> {
  const { clientId, logId } = await params;
  return logPageTitle(clientId, logId);
}

/** One logged workout: planned against actual, comments, and corrections. A past client's log stays readable. */
export default async function LogPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string; logId: string }>;
  searchParams: Promise<{ edit?: string | string[]; award?: string | string[]; with?: string | string[] }>;
}) {
  const { userId, units, workspaceId } = await requireCoach();
  const [{ clientId, logId }, query] = await Promise.all([params, searchParams]);
  const awardNow = query.award === '1';
  const supabase = await createServerSupabase();
  const [client, loaded] = await Promise.all([getClient(clientId), getLog(logId)]);
  // RLS limits the log to this coach's workspace; it must also belong to the client in the URL.
  if (!client || !loaded || loaded.clientId !== client.id) notFound();
  const { log, correctedAt } = loaded;
  const byCoach = isLoggedByCoach({ loggedBy: loaded.loggedBy, clientId: loaded.clientId });

  // A workout in progress opens live (and, with ?with=, whoever the coach switched to in the Training now tabs).
  // Once it is finished, the page below shows the finished log.
  const switchedTo = typeof query.with === 'string' ? query.with : null;
  if (log.status === 'in_progress' || switchedTo) {
    const now = await loadTrainingNow(supabase, { workspaceId, coachId: userId });
    const active = pickActivePane(now.panes, [switchedTo, log.status === 'in_progress' ? log.id : null]);
    if (active) {
      const paneIds = now.panes.flatMap((p) => p.log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)));
      return (
        <WeightEachProvider ids={await loadEachExerciseIds(supabase, paneIds)}>
          <TrainingNowHost panes={now.panes} inProgressIds={now.inProgressIds} activeLogId={active} workspaceId={workspaceId} units={units} renderedAt={renderTime()} coachId={userId} />
        </WeightEachProvider>
      );
    }
  }

  const swappedIds = [...new Set(log.blocks.flatMap((b) => b.exercises.flatMap((e) => (e.swappedFromExerciseId ? [e.swappedFromExerciseId] : []))))];
  // The plan it followed, for the "Changed" tag (swapped, added or removed exercises), by link only (as followedPlan on
  // the phone): its planned workout, else the one its exercises link to (a coach's workout the client started from
  // "From your coach"). No link: no tag. Never worth an error page.
  const readPlan = async (): Promise<{ data: unknown }> => {
    if (log.status !== 'completed') return { data: null };
    let workoutId = log.workoutId;
    const link = linkedPlanExerciseIds(log)[0];
    if (!workoutId && link) {
      const { data } = await supabase.from('workout_exercises').select('workout_id').eq('id', link).eq('workspace_id', workspaceId).maybeSingle();
      workoutId = data?.workout_id ?? null;
    }
    if (!workoutId) return { data: null };
    const { data } = await supabase.from('workouts').select(WORKOUT_TREE_SELECT).eq('id', workoutId).eq('workspace_id', workspaceId).maybeSingle();
    return { data };
  };
  const planRead = readPlan();
  const [comments, swapped, award, eachIds, plan] = await Promise.all([
    supabase.from('workout_log_comments').select('id, body, created_at, author_id').eq('log_id', log.id).order('created_at').order('id'),
    swappedIds.length ? supabase.from('exercises').select('id, name').in('id', swappedIds) : Promise.resolve({ data: [], error: null }),
    supabase.from('awards').select('result').eq('log_id', log.id).maybeSingle(),
    loadEachExerciseIds(supabase, log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))),
    planRead,
  ]);
  // The select string is a plain constant, so supabase-js cannot infer its shape; WorkoutTreeRow describes it.
  const changes = plan.data ? planChanges(workoutRowToDoc(plan.data as unknown as WorkoutTreeRow), log) : null;
  const changedLine = changes && isChanged(changes) ? planChangesLine(changes) : null;
  if (award.error) throw new Error(`Could not load awards: ${award.error.message}`);
  if (comments.error) throw new Error(`Could not load comments: ${comments.error.message}`);
  if (swapped.error) throw new Error(`Could not load exercises: ${swapped.error.message}`);
  const authorIds = [...new Set(comments.data.flatMap((c) => (c.author_id ? [c.author_id] : [])))];
  const authors = authorIds.length ? await supabase.from('profiles').select('id, full_name').in('id', authorIds) : { data: [], error: null };
  if (authors.error) throw new Error(`Could not load comment authors: ${authors.error.message}`);
  const authorName = new Map((authors.data ?? []).map((a) => [a.id, a.full_name || 'Coach']));

  const commentViews: CommentView[] = comments.data.map((c) => ({
    id: c.id,
    body: c.body,
    createdAt: c.created_at,
    authorName: c.author_id === userId ? 'You' : (authorName.get(c.author_id ?? '') ?? 'Coach'),
    mine: c.author_id === userId,
  }));
  const swappedFrom = Object.fromEntries(swapped.data.map((e) => [e.id, e.name]));
  const sets = completedSetCount(log);
  const volumeKg = logVolumeKg(log);

  return (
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
          {awardHasPrs(award.data?.result) ? <Chip tone="achievement">PR</Chip> : null}
          {log.autoFinished ? <Chip tone="warning">Auto-finished</Chip> : null}
          {byCoach ? <Chip tone="info">Logged by coach</Chip> : null}
          {isPlannedLog(log) ? null : <Chip>Unplanned</Chip>}
          {changedLine ? (
            <Chip tone="warning" wrap>
              Changed · {changedLine}
            </Chip>
          ) : null}
          {correctedAt ? (
            <Chip tone="info">
              Edited by coach · <LocalDate iso={correctedAt} />
            </Chip>
          ) : null}
        </div>
        {log.status === 'in_progress' && loaded.plannedWorkoutId ? (
          <ButtonLink href={`/clients/${client.id}/log/${loaded.plannedWorkoutId}`} variant="secondary" className={styles.openSession}>
            {byCoach ? 'Continue the session' : 'Watch or take over'}
          </ButtonLink>
        ) : null}
        <ClientNote text={log.notes} {...(byCoach ? { label: 'Session note', caption: 'Session note' } : { label: "Client's note on this workout" })} />
      </header>

      <WeightEachProvider ids={eachIds}>
        <CorrectForm log={log} units={units} swappedFrom={swappedFrom} byCoach={byCoach} canCorrect={log.status === 'completed'} startEditing={query.edit === '1'} />
      </WeightEachProvider>
      <Comments logId={log.id} comments={commentViews} />
      <LiveRefresh on={[{ table: 'workout_logs', filter: `id=eq.${log.id}` }, { table: 'awards', filter: `log_id=eq.${log.id}` }]} renderedAt={renderTime()} />
    </div>
  );
}
