// Server reads for Swap today's workout: the coach's switch (client_settings), which planned workouts have a log done
// instead (workout_logs.replaces_workout_id) and the client's past workouts. Writes go through save_workout_log, with
// the log's "swap" key; the workout chosen without starting it goes through set_planned_swap / clear_planned_swap.
// Every read here is new in this build; a failure shows the screen as if there were no swaps.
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
  type RepeatChoice,
  type WorkoutDoc,
  type WorkoutTreeRow,
  copiedBlocks,
  type LogBlockDoc,
} from '@caltracker/shared';
import { todayCacheKey } from './device-cache-keys';
import { myUserId } from './me';
import { supabase } from './supabase';
import { fetchLog } from './log-api';
import { fetchMyCoachName, fetchWorkoutDetail } from './workouts-api';
import {
  alternatesByWorkout,
  allowSwapFrom,
  programSwapChoices,
  type ProgramChoice,
  type ProgramCopyRow,
  type SwapAlternate,
  fromStoredSwapSource,
  nextStoredSwapSources,
  parseCachedAllowSwap,
  plannedSwapFromRow,
  swapSourceKey,
  toStoredSwapSource,
  usableFrom,
  type PlannedSwap,
  type ServerSwapLog,
  type SwapSource,
} from './workout-swap-logic';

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

const plannedKey = (userId: string) => todayCacheKey('plannedSwaps', userId);
/** How many chosen workouts the phone's copy keeps (newest last): only today's matter, so a few days' worth is plenty. */
const PLANNED_CACHE_MAX = 30;

const toRow = (s: PlannedSwap) => ({ workout_id: s.workoutId, source_kind: s.sourceKind, source_id: s.sourceId, name: s.name });

async function readPlannedCopy(me: string): Promise<PlannedSwap[]> {
  const raw = await AsyncStorage.getItem(plannedKey(me));
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.flatMap((r) => plannedSwapFromRow(r) ?? []) : [];
}

/** The phone's copy, with the swaps of `workoutIds` replaced by `fresh` (the others kept). Never throws. */
async function writePlannedCopy(me: string, workoutIds: readonly string[], fresh: readonly PlannedSwap[]): Promise<void> {
  try {
    const ids = new Set(workoutIds);
    const kept = (await readPlannedCopy(me).catch(() => [])).filter((s) => !ids.has(s.workoutId));
    await AsyncStorage.setItem(plannedKey(me), JSON.stringify([...kept, ...fresh].slice(-PLANNED_CACHE_MAX).map(toRow)));
  } catch {
    // Only a copy for showing sooner: the server read is the truth.
  }
}

/** The workouts chosen for planned workouts (not started yet) as last read on this phone, or null when there is none. */
export async function readCachedPlannedSwaps(): Promise<PlannedSwap[] | null> {
  try {
    const me = await myId();
    if (!me || (await AsyncStorage.getItem(plannedKey(me))) === null) return null;
    return await readPlannedCopy(me);
  } catch {
    return null;
  }
}

/** The workouts the client chose for any of these planned workouts (planned_swaps). Saved on the phone too. */
export async function fetchPlannedSwaps(workoutIds: readonly string[]): Promise<PlannedSwap[]> {
  const ids = [...new Set(workoutIds)].filter((id) => UUID.test(id));
  const me = await myId();
  if (ids.length === 0 || !me) return [];
  const { data, error } = await supabase
    .from('planned_swaps')
    .select('workout_id, source_kind, source_id, name')
    .eq('client_id', me)
    .in('workout_id', ids);
  if (error) throw new Error(`planned swaps: ${error.message}`);
  const swaps = data.flatMap((r) => plannedSwapFromRow(r) ?? []);
  void writePlannedCopy(me, ids, swaps);
  return swaps;
}

/** Stores `sourceId` as the workout to do instead of `workoutId` (set_planned_swap: it checks the switch, the day and the source). */
export async function setPlannedSwap(workoutId: string, kind: PlannedSwap['sourceKind'], sourceId: string): Promise<PlannedSwap> {
  const { data, error } = await supabase.rpc('set_planned_swap', { p_workout_id: workoutId, p_source_kind: kind, p_source_id: sourceId });
  // Keep the server's code, so the screen can tell a workout that is gone from no connection.
  if (error) throw Object.assign(new Error(`set planned swap: ${error.message}`), { code: error.code });
  const swap = plannedSwapFromRow(data);
  if (!swap) throw new Error('set planned swap: unexpected answer');
  const me = await myId();
  if (me) void writePlannedCopy(me, [workoutId], [swap]);
  return swap;
}

/** Goes back to the planned workout itself (clear_planned_swap). */
export async function clearPlannedSwap(workoutId: string): Promise<void> {
  const { error } = await supabase.rpc('clear_planned_swap', { p_workout_id: workoutId });
  if (error) throw new Error(`clear planned swap: ${error.message}`);
  const me = await myId();
  if (me) void writePlannedCopy(me, [workoutId], []);
}

const sourcesKey = (userId: string) => todayCacheKey('plannedSwapSources', userId);

async function readSourceCopy(me: string): Promise<Array<{ key: string; source: SwapSource }>> {
  const raw = await AsyncStorage.getItem(sourcesKey(me));
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.flatMap((r) => fromStoredSwapSource(r) ?? []) : [];
}

// One write at a time: two sources read together must not drop each other.
let sourceWrites: Promise<void> = Promise.resolve();

/** Saves (or, with null: gone, removes) a chosen workout's source on the phone, keeping only those of planned swaps. Never throws. */
function writeSourceCopy(me: string, key: string, source: SwapSource | null): Promise<void> {
  sourceWrites = sourceWrites.then(async () => {
    try {
      const keep = new Set((await readPlannedCopy(me).catch(() => [])).map(swapSourceKey));
      const next = nextStoredSwapSources(await readSourceCopy(me).catch(() => []), key, source, keep);
      await AsyncStorage.setItem(sourcesKey(me), JSON.stringify(next.map((s) => toStoredSwapSource(s.source))));
    } catch {
      // Only a copy for showing (and starting) without signal: the server read is the truth.
    }
  });
  return sourceWrites;
}

/** Every chosen workout's source as last read on this phone, by source key (swapSourceKey). Empty when none. */
export async function readCachedSwapSources(): Promise<Record<string, SwapSource>> {
  try {
    const me = await myId();
    return me ? Object.fromEntries((await readSourceCopy(me)).map((s) => [s.key, s.source])) : {};
  } catch {
    return {};
  }
}

/** One chosen workout's source as last read on this phone, or null when the phone has none. */
export async function readCachedSwapSource(swap: PlannedSwap): Promise<SwapSource | null> {
  return (await readCachedSwapSources())[swapSourceKey(swap)] ?? null;
}

/**
 * The chosen workout itself, for its card and to start it: the coach's workout, or the past log with the exercises the
 * client can still log. Null when it is gone (deleted, or no longer readable); throws when the server can't be reached.
 * Saved on the phone too (a gone one is removed), so the card and Start work without signal.
 */
export async function fetchSwapSource(swap: PlannedSwap): Promise<SwapSource | null> {
  const source = await readSwapSource(swap);
  const me = await myId();
  if (me) void writeSourceCopy(me, swapSourceKey(swap), source);
  return source;
}

/** The same, read from the server only: nothing is saved on the phone (an added workout keeps its own copies). */
export async function readSwapSource(swap: PlannedSwap): Promise<SwapSource | null> {
  if (swap.sourceKind === 'alternate') {
    const doc = await fetchAlternateWorkout(swap.workoutId, swap.sourceId);
    return doc ? { kind: 'coach', doc } : null;
  }
  if (swap.sourceKind === 'coach') {
    const detail = await fetchWorkoutDetail(swap.sourceId);
    return detail ? { kind: 'coach', doc: detail.doc } : null;
  }
  const log = await fetchLog(swap.sourceId);
  if (!log) return null;
  const usable = await fetchUsableExercises(log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)));
  return { kind: 'past', log, usable };
}

/**
 * The client's logs (not discarded) done instead of any of these planned workouts. An empty list is the server's
 * answer (or no ids to ask about): with nobody signed in it throws, like any read that could not be made, so
 * "none" is never mistaken for "the server has none" (that ended a swap's Done ✓ note at an offline start).
 */
export async function fetchSwapLogs(workoutIds: readonly string[]): Promise<ServerSwapLog[]> {
  const ids = [...new Set(workoutIds)].filter((id) => UUID.test(id));
  if (ids.length === 0) return [];
  const me = await myId();
  if (!me) throw new Error('swap logs: not signed in');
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
  /** `exerciseNames`: what doing it again copies (copiedBlocks), in order: the sheet's count and search. */
  repeat: Array<RepeatChoice<WorkoutDoc> & { exerciseNames: string[] }>;
};

const LOG_SHAPE_SELECT =
  'id, workout_id, any_time_workout_id, name, finished_at, log_blocks(position, kind, picked_exercise_id, log_exercises(id, position, exercise_id, planned_workout_exercise_id, ' +
  'exercises!log_exercises_exercise_id_fkey(name), log_sets(completed_at)))';

type LogShapeRow = {
  id: string;
  workout_id: string | null;
  any_time_workout_id: string | null;
  name: string;
  finished_at: string | null;
  log_blocks: Array<{
    position: number;
    kind: LogBlockDoc['kind'];
    picked_exercise_id: string | null;
    log_exercises: Array<{
      id: string;
      position: number;
      exercise_id: string;
      planned_workout_exercise_id: string | null;
      exercises: { name: string } | null;
      log_sets: Array<{ completed_at: string | null }>;
    }>;
  }>;
};

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

function toPastLog(r: LogShapeRow & { finished_at: string }) {
  const blocks = [...r.log_blocks].sort(byPosition).map((b) => ({
    kind: b.kind,
    pickedExerciseId: b.picked_exercise_id,
    exercises: [...b.log_exercises].sort(byPosition).map((e) => ({
      id: e.id,
      exerciseId: e.exercise_id,
      exerciseName: e.exercises?.name ?? 'Exercise',
      plannedWorkoutExerciseId: e.planned_workout_exercise_id,
      sets: e.log_sets.map((s) => ({ completedAt: s.completed_at })),
    })),
  }));
  return {
    blocks,
    logId: r.id,
    finishedAt: r.finished_at,
    log: { workoutId: r.workout_id, anyTimeWorkoutId: r.any_time_workout_id, name: r.name, blocks },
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
  // Every link (not just the first): the coach may have removed some of the plan's exercises since. None for a session of
  // a workout shared without a day: it is never compared (followedPlan).
  const links = heads.flatMap((p) =>
    p.log.workoutId || p.log.anyTimeWorkoutId || linkedPlanExerciseIds(p.log).some((id) => known.has(id)) ? [] : linkedPlanExerciseIds(p.log).filter((id) => UUID.test(id)),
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
  const namesByLog = new Map(past.map((p) => [p.logId, copiedBlocks(p.blocks, usable).flatMap((b) => b.exercises.map((e) => e.exerciseName))]));
  return {
    coachFirstName: coachName ? splitFullName(coachName).firstName || null : null,
    coach: groups.coach,
    repeat: groups.repeat.map((r) => ({ ...r, exerciseNames: namesByLog.get(r.logId) ?? [] })),
  };
}

/**
 * The coach's alternates for any of these planned workouts (swap_alternates: only the client's own, planned for today, a
 * day either way), by planned workout id. A failure throws (the caller shows no alternates).
 */
export async function fetchSwapAlternates(workoutIds: readonly string[]): Promise<Record<string, SwapAlternate[]>> {
  const ids = [...new Set(workoutIds)].filter((id) => UUID.test(id)).slice(0, 60);
  if (ids.length === 0) return {};
  const { data, error } = await supabase.rpc('swap_alternates', { p_workout_ids: ids });
  if (error) throw new Error(`swap alternates: ${error.message}`);
  return alternatesByWorkout(data);
}

/** One alternate as a whole workout (swap_alternate_workout), or null when it is no longer an alternate of that day. */
export async function fetchAlternateWorkout(plannedId: string, alternateId: string): Promise<WorkoutDoc | null> {
  if (!UUID.test(plannedId) || !UUID.test(alternateId)) return null;
  const { data, error } = await supabase.rpc('swap_alternate_workout', { p_workout_id: plannedId, p_alternate_id: alternateId });
  if (error) throw new Error(`alternate workout: ${error.message}`);
  // The function builds the same shape as WORKOUT_TREE_SELECT (see the migration), as json.
  return data ? workoutRowToDoc(data as unknown as WorkoutTreeRow) : null;
}

/**
 * "From your program" (switch on): one choice per workout of the program the planned workout belongs to, other than
 * that one (programSwapChoices). Empty when it isn't from a program.
 */
export async function fetchProgramChoices(plannedId: string): Promise<ProgramChoice[]> {
  const me = await myId();
  if (!me || !UUID.test(plannedId)) return [];
  const planned = await supabase.from('workouts').select('id, workspace_id, assignment_id, source_workout_id').eq('id', plannedId).maybeSingle();
  if (planned.error) throw new Error(`planned workout: ${planned.error.message}`);
  const assignmentId = planned.data?.assignment_id;
  if (!assignmentId) return [];
  const [assignment, copies, serverToday] = await Promise.all([
    supabase.from('program_assignments').select('start_date').eq('id', assignmentId).maybeSingle(),
    supabase
      .from('workouts')
      // Exercises hang off blocks (no direct link from workouts), so they are counted here.
      .select('id, name, source_workout_id, planned_on, scheduled_on, workout_blocks(workout_exercises(id))')
      .eq('client_id', me)
      .eq('assignment_id', assignmentId),
    // The day the server's swap checks use (client_today, from the client's time zone), not the phone's clock.
    supabase.rpc('my_client_today', { p_workspace: planned.data?.workspace_id ?? '' }),
  ]);
  if (assignment.error) throw new Error(`program: ${assignment.error.message}`);
  if (copies.error) throw new Error(`program workouts: ${copies.error.message}`);
  if (!assignment.data) return [];
  const rows: ProgramCopyRow[] = copies.data.map((r) => ({
    id: r.id,
    name: r.name,
    source_workout_id: r.source_workout_id,
    planned_on: r.planned_on,
    scheduled_on: r.scheduled_on,
    exercise_count: r.workout_blocks.reduce((n, b) => n + b.workout_exercises.length, 0),
  }));
  return programSwapChoices(rows, { id: plannedId, sourceWorkoutId: planned.data?.source_workout_id ?? null }, assignment.data.start_date, serverToday.data ?? localToday());
}

/** Trades the client's workouts of two days (swap_workout_days: it checks the coach's switch, past and done days). */
export async function swapWorkoutDays(dayA: string, dayB: string): Promise<void> {
  const { error } = await supabase.rpc('swap_workout_days', { p_day_a: dayA, p_day_b: dayB });
  // Keep the server's code so the screen can say why (coach's switch off, past or started day, paused account).
  if (error) throw Object.assign(new Error(`swap workout days: ${error.message}`), { code: error.code });
}
