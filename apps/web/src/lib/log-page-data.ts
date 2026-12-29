import type { SupabaseClient } from '@supabase/supabase-js';
import {
  WORKOUT_TREE_SELECT,
  describePlanChanges,
  isChanged,
  linkedPlanExerciseIds,
  planChangeItems,
  planChanges,
  workoutRowToDoc,
  type Database,
  type PlanChangeDescription,
  type WorkoutLogDoc,
  type WorkoutTreeRow,
} from '@caltracker/shared';
import { loadClient, type ClientRef } from '@/app/(coach)/clients/[clientId]/client';
import type { CommentView } from '@/app/(coach-shell)/log-shell/comments';
import { loadLog } from '@/lib/logs';
import { loadTrainingNow, pickActivePane, type TrainingNow } from '@/lib/training-now';
import { exerciseAndOptionIds, loadEachExerciseIds } from '@/lib/weight-each';

// One logged workout's page (app/(coach-shell)/log-shell, at /clients/<id>/logs/<id>), read in the browser with the coach's
// own token: row-level security limits every query to the coach's workspace, and the database refuses the token until
// the session has been vouched for (two-step, lib/coach-gate). The same queries and rules the page ran on the server
// before it became a shell.

export type LogPageQuery = { clientId: string; logId: string; switchedTo: string | null };

export type LogPage =
  | { kind: 'not-found' }
  /** A workout in progress opens live (Training now): every pane, and the one on screen. */
  | { kind: 'live'; title: string; now: TrainingNow; activeLogId: string; eachIds: string[] }
  | {
      kind: 'log';
      /** The tab title, as the server page's: "Upper Body A · Maya Patel · Clients". */
      title: string;
      client: ClientRef;
      log: WorkoutLogDoc;
      correctedAt: string | null;
      loggedBy: string | null;
      plannedWorkoutId: string | null;
      comments: CommentView[];
      swappedFrom: Record<string, string>;
      /** The award's result (PRs), or null. */
      awardResult: unknown;
      eachIds: string[];
      /** How it differed from its plan, for the "Changed" tag and its list; null when it followed it or has none. */
      changes: PlanChangeDescription | null;
    };

export async function loadLogPage(
  supabase: SupabaseClient<Database>,
  { workspaceId, userId }: { workspaceId: string; userId: string },
  { clientId, logId, switchedTo }: LogPageQuery,
): Promise<LogPage> {
  const [client, loaded] = await Promise.all([loadClient(supabase, workspaceId, clientId), loadLog(supabase, logId)]);
  // RLS limits the log to this coach's workspace; it must also belong to the client in the address.
  if (!client || !loaded || loaded.clientId !== client.id) return { kind: 'not-found' };
  const { log } = loaded;
  const title = [log.name, client.name, 'Clients'].filter((p) => p.trim()).join(' · ');

  // A workout in progress opens live (and, with ?with=, whoever the coach switched to in the Training now tabs).
  // Once it is finished, the page below shows the finished log.
  if (log.status === 'in_progress' || switchedTo) {
    const now = await loadTrainingNow(supabase, { workspaceId, coachId: userId });
    const active = pickActivePane(now.panes, [switchedTo, log.status === 'in_progress' ? log.id : null]);
    if (active) {
      const paneIds = now.panes.flatMap((p) => p.log.blocks.flatMap((b) => b.exercises.flatMap(exerciseAndOptionIds)));
      return { kind: 'live', title, now, activeLogId: active, eachIds: await loadEachExerciseIds(supabase, paneIds) };
    }
  }

  const swappedIds = [...new Set(log.blocks.flatMap((b) => b.exercises.flatMap((e) => (e.swappedFromExerciseId ? [e.swappedFromExerciseId] : []))))];
  // The plan it followed, for the "Changed" tag (swapped, added or removed exercises), by link only (as followedPlan on
  // the phone): its planned workout, else the one its exercises link to (a coach's workout the client started from
  // "From your coach"). No link: no tag. Never worth an error page.
  const readPlan = async (): Promise<{ data: unknown }> => {
    if (log.status !== 'completed') return { data: null };
    // A workout shared without a day changes under its old sessions (the coach edits it in place), so comparing one with
    // it now would call the coach's own edit a swap the client made.
    if (!log.workoutId && log.anyTimeWorkoutId) return { data: null };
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
  const [comments, swapped, award, eachIds, plan] = await Promise.all([
    supabase.from('workout_log_comments').select('id, body, created_at, author_id').eq('log_id', log.id).order('created_at').order('id'),
    swappedIds.length ? supabase.from('exercises').select('id, name').in('id', swappedIds) : Promise.resolve({ data: [], error: null }),
    supabase.from('awards').select('result').eq('log_id', log.id).maybeSingle(),
    loadEachExerciseIds(supabase, log.blocks.flatMap((b) => b.exercises.flatMap(exerciseAndOptionIds))),
    readPlan().catch(() => ({ data: null })),
  ]);
  // The select string is a plain constant, so supabase-js cannot infer its shape; WorkoutTreeRow describes it.
  const changes = plan.data ? planChanges(workoutRowToDoc(plan.data as unknown as WorkoutTreeRow), log) : null;
  if (award.error) throw new Error(`Could not load awards: ${award.error.message}`);
  if (comments.error) throw new Error(`Could not load comments: ${comments.error.message}`);
  if (swapped.error) throw new Error(`Could not load exercises: ${swapped.error.message}`);
  const authorIds = [...new Set(comments.data.flatMap((c) => (c.author_id ? [c.author_id] : [])))];
  const authors = authorIds.length ? await supabase.from('profiles').select('id, full_name').in('id', authorIds) : { data: [], error: null };
  if (authors.error) throw new Error(`Could not load comment authors: ${authors.error.message}`);
  const authorName = new Map((authors.data ?? []).map((a) => [a.id, a.full_name || 'Coach']));

  return {
    kind: 'log',
    title,
    client,
    log,
    correctedAt: loaded.correctedAt,
    loggedBy: loaded.loggedBy,
    // A session from the Any time list has no planned workout: its session page is the shared workout's.
    plannedWorkoutId: loaded.plannedWorkoutId ?? log.anyTimeWorkoutId ?? null,
    comments: comments.data.map((c) => ({
      id: c.id,
      body: c.body,
      createdAt: c.created_at,
      authorName: c.author_id === userId ? 'You' : (authorName.get(c.author_id ?? '') ?? 'Coach'),
      mine: c.author_id === userId,
    })),
    swappedFrom: Object.fromEntries(swapped.data.map((e) => [e.id, e.name])),
    awardResult: award.data?.result ?? null,
    eachIds,
    changes: changes && isChanged(changes) ? describePlanChanges(planChangeItems(changes)) : null,
  };
}
