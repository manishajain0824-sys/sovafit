// Server reads for Swap today's workout: the coach's switch (client_settings), which planned workouts have a log done
// instead (workout_logs.replaces_workout_id) and the client's past workouts. Writes go through save_workout_log, with
// the log's "swap" key. Every read here is new in this build; a failure shows the screen as if there were no swaps.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  LOG_STATUSES,
  WORKOUT_TREE_SELECT,
  coachChoiceRange,
  linkedPlanExerciseIds,
  localToday,
  pastWorkoutChoices,
  splitFullName,
  withUsableExercises,
  workoutPickerGroups,
  workoutRowToDoc,
  type CoachChoice,
  type ExerciseUsable,
  type PastLogInput,
  type RepeatChoice,
  type WorkoutDoc,
  type WorkoutTreeRow,
} from '@caltracker/shared';
import { todayCacheKey } from './device-cache-keys';
import { myUserId } from './me';
import { supabase } from './supabase';
import { fetchMyCoachName } from './workouts-api';
import { allowSwapFrom, parseCachedAllowSwap, usableFrom, type ServerSwapLog } from './workout-swap-logic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How many finished workouts to read for "Repeat what you did" (repeats are shown once, so fewer show). */
const PAST_READ = 60;
/** How many plan-exercise ids one request looks up. */
const LINK_BATCH = 100;

// The user id from supabase-js's auth events (me.ts): no extra session read per request.
const myId = (): Promise<string | null> => myUserId();

const allowKey = (userId: string) => todayCacheKey('swapAllowed', userId);

/** The switch as last read on this phone, or null when it was never read. */
export async function readCachedAllowSwap(): Promise<boolean | null> {
  try {
    const me = await myId();
    return me ? parseCachedAllowSwap(await AsyncStorage.getItem(allowKey(me))) : null;
  } catch {
    return null;
  }
}

/** Whether the coach lets this client swap today's workout (no row: off). Saved on the phone for reading offline. */
export async function fetchAllowWorkoutSwap(): Promise<boolean> {
  const me = await myId();
  if (!me) return false;
  const { data, error } = await supabase.from('client_settings').select('allow_workout_swap').eq('user_id', me).maybeSingle();
  if (error) throw new Error(`client settings: ${error.message}`);
  const on = allowSwapFrom(data);
  void AsyncStorage.setItem(allowKey(me), on ? 'true' : 'false').catch(() => undefined);
  return on;
}

/** The client's logs (not discarded) done instead of any of these planned workouts. */
export async function fetchSwapLogs(workoutIds: readonly string[]): Promise<ServerSwapLog[]> {
  const ids = [...new Set(workoutIds)].filter((id) => UUID.test(id));
  const me = await myId();
  if (ids.length === 0 || !me) return [];
  const { data, error } = await supabase
    .from('workout_logs')
    .select('id, name, status, replaces_workout_id, swap_kind')
    .eq('client_id', me)
    .neq('status', 'discarded')
    .in('replaces_workout_id', ids);
  if (error) throw new Error(`swap logs: ${error.message}`);
  return data.flatMap((r) =>
    r.replaces_workout_id && (r.swap_kind === 'past' || r.swap_kind === 'own') && LOG_STATUSES.includes(r.status)
      ? [{ id: r.id, name: r.name, replacesWorkoutId: r.replaces_workout_id, swapKind: r.swap_kind, status: r.status }]
      : [],
  );
}

/** The workspace the signed-in person is a client of now (a client has exactly one), or null. */
async function myClientWorkspace(me: string): Promise<string | null> {
  const { data, error } = await supabase.from('workspace_members').select('workspace_id').eq('user_id', me).eq('role', 'client').maybeSingle();
  if (error) throw new Error(`workspace: ${error.message}`);
  return data?.workspace_id ?? null;
}

/**
 * Which of these exercises the client can still log, by the save's own rule (exercise_usable_in): a built-in, or a
 * custom exercise of the workspace they are a client of now. One that was deleted, or belongs to an earlier coach, is
 * not: the save would refuse the whole log, for good.
 */
export async function fetchUsableExercises(exerciseIds: readonly string[]): Promise<ExerciseUsable> {
  const me = await myId();
  const ids = [...new Set(exerciseIds)].filter((id) => UUID.test(id));
  if (!me || ids.length === 0) return () => false;
  const ws = await myClientWorkspace(me);
  if (!ws) return () => false;
  const { data, error } = await supabase.from('exercises').select('id, workspace_id').in('id', ids);
  if (error) throw new Error(`exercises: ${error.message}`);
  return usableFrom(data, ws);
}

/** What the "Log a workout" sheet lists: the coach's planned workouts and the client's own finished ones. */
export type PickerData = {
  /** The coach's first name ("Coach Luis"), or null when it can't be read. */
  coachFirstName: string | null;
  coach: Array<CoachChoice<WorkoutDoc>>;
  /** `exerciseNames`: what the client did (the log's exercises, in order), for the sheet's search. */
  repeat: Array<RepeatChoice<WorkoutDoc> & { exerciseNames: string[] }>;
};

const LOG_SHAPE_SELECT =
  'id, workout_id, name, finished_at, log_blocks(position, log_exercises(position, exercise_id, planned_workout_exercise_id, ' +
  'exercises!log_exercises_exercise_id_fkey(name), log_sets(completed_at)))';

type LogShapeRow = {
  id: string;
  workout_id: string | null;
  name: string;
  finished_at: string | null;
  log_blocks: Array<{
    position: number;
    log_exercises: Array<{
      position: number;
      exercise_id: string;
      planned_workout_exercise_id: string | null;
      exercises: { name: string } | null;
      log_sets: Array<{ completed_at: string | null }>;
    }>;
  }>;
};

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

function toPastLog(r: LogShapeRow & { finished_at: string }): PastLogInput & { exerciseIds: string[] } {
  const blocks = [...r.log_blocks].sort(byPosition).map((b) => ({
    exercises: [...b.log_exercises].sort(byPosition).map((e) => ({
      exerciseId: e.exercise_id,
      exerciseName: e.exercises?.name ?? 'Exercise',
      plannedWorkoutExerciseId: e.planned_workout_exercise_id,
      sets: e.log_sets.map((s) => ({ completedAt: s.completed_at })),
    })),
  }));
  return {
    logId: r.id,
    finishedAt: r.finished_at,
    log: { workoutId: r.workout_id, name: r.name, blocks },
    exerciseIds: blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)),
  };
}

/** The client's planned workouts (with the current coach) by id, as whole docs. */
async function plannedByIds(me: string, ws: string, ids: readonly string[]): Promise<WorkoutDoc[]> {
  const want = [...new Set(ids)].filter((id) => UUID.test(id));
  if (want.length === 0) return [];
  const { data, error } = await supabase.from('workouts').select(WORKOUT_TREE_SELECT).eq('client_id', me).eq('workspace_id', ws).in('id', want);
  if (error) throw new Error(`planned workouts: ${error.message}`);
  // The select string is a plain constant, so supabase-js cannot infer its shape; WorkoutTreeRow describes it.
  return (data as unknown as WorkoutTreeRow[]).map(workoutRowToDoc);
}

/**
 * Everything the "Log a workout" sheet shows (workoutPickerGroups): the coach's planned workouts of this week and the
 * two before (coachChoiceRange), and the client's finished workouts with their current coach, newest first, each with
 * the plan it followed (followedPlan: its own planned workout, or the one a coach copy's exercises link to) to tell
 * whether it changed. A workout none of whose exercises can still be logged is left out. `excludeId`: today's workout being swapped.
 */
export async function fetchPickerData(excludeId: string | null): Promise<PickerData> {
  const me = await myId();
  if (!me) return { coachFirstName: null, coach: [], repeat: [] };
  const ws = await myClientWorkspace(me);
  if (!ws) return { coachFirstName: null, coach: [], repeat: [] };
  const today = localToday();
  const { from, to } = coachChoiceRange(today);
  const [windowRes, logsRes, coachName] = await Promise.all([
    supabase
      .from('workouts')
      .select(WORKOUT_TREE_SELECT)
      .eq('client_id', me)
      .eq('workspace_id', ws)
      .gte('scheduled_on', from)
      .lte('scheduled_on', to)
      .order('scheduled_on'),
    supabase
      .from('workout_logs')
      .select(LOG_SHAPE_SELECT)
      .eq('client_id', me)
      .eq('workspace_id', ws)
      .eq('status', 'completed')
      .not('finished_at', 'is', null)
      .order('finished_at', { ascending: false })
      .limit(PAST_READ),
    fetchMyCoachName(),
  ]);
  if (windowRes.error) throw new Error(`coach workouts: ${windowRes.error.message}`);
  if (logsRes.error) throw new Error(`past workouts: ${logsRes.error.message}`);
  // Both select strings are built by concatenation, so supabase-js cannot infer their shapes.
  const windowRows = windowRes.data as unknown as WorkoutTreeRow[];
  const planned = windowRows.map((r) => ({ doc: workoutRowToDoc(r), scheduledOn: r.scheduled_on ?? '' }));
  const rows = (logsRes.data as unknown as LogShapeRow[]).flatMap((r) => (r.finished_at ? [toPastLog({ ...r, finished_at: r.finished_at })] : []));
  // The plans the newest of each name followed (followedPlan, by link only), when not already read: a planned log's own
  // workout, or the workout a coach copy's exercises link to (workout_exercises.id → workout_id). Read alongside the
  // usable-exercise check; a log the check later drops just has its plan read for nothing.
  const plans = new Map(planned.map((w) => [w.doc.id, w.doc]));
  const known = new Set(planned.flatMap((w) => w.doc.blocks.flatMap((b) => b.exercises.map((e) => e.id))));
  const newest = new Set(pastWorkoutChoices(rows.map((p) => ({ logId: p.logId, name: p.log.name, finishedAt: p.finishedAt })), rows.length).map((n) => n.logId));
  const heads = rows.filter((p) => newest.has(p.logId));
  const ownIds = heads.flatMap((p) => (p.log.workoutId && !plans.has(p.log.workoutId) ? [p.log.workoutId] : []));
  // Every link (not just the first): the coach may have removed some of the plan's exercises since.
  const links = heads.flatMap((p) =>
    p.log.workoutId || linkedPlanExerciseIds(p.log).some((id) => known.has(id)) ? [] : linkedPlanExerciseIds(p.log).filter((id) => UUID.test(id)),
  );
  const [usable, linkedPlans] = await Promise.all([
    fetchUsableExercises(rows.flatMap((r) => r.exerciseIds)),
    (async () => {
      const linkedIds: string[] = [];
      if (links.length > 0) {
        const ids = [...new Set(links)];
        // In batches, so no request URL grows too long.
        for (let i = 0; i < ids.length; i += LINK_BATCH) {
          const { data, error } = await supabase
            .from('workout_exercises')
            .select('workout_id')
            .eq('client_id', me)
            .eq('workspace_id', ws)
            .in('id', ids.slice(i, i + LINK_BATCH));
          if (error) throw new Error(`plan links: ${error.message}`);
          linkedIds.push(...data.map((r) => r.workout_id));
        }
      }
      return plannedByIds(me, ws, [...ownIds, ...linkedIds]);
    })(),
  ]);
  const past = withUsableExercises(rows, usable);
  for (const doc of linkedPlans) plans.set(doc.id, doc);

  const groups = workoutPickerGroups({ planned, past, plans, today, excludeId });
  // The exercise names are already read with the logs (LOG_SHAPE_SELECT): no extra request for the search.
  const namesByLog = new Map(past.map((p) => [p.logId, p.log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseName))]));
  return {
    coachFirstName: coachName ? splitFullName(coachName).firstName || null : null,
    coach: groups.coach,
    repeat: groups.repeat.map((r) => ({ ...r, exerciseNames: namesByLog.get(r.logId) ?? [] })),
  };
}
