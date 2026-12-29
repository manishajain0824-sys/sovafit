// Reads for the client's Today, Workouts and workout detail screens. Read only: nothing here writes a workout.
// RLS already limits workouts to the signed-in client's own (and only while they are still a client); the
// client_id filter also keeps library workouts out if a coach ever signs in to the phone app.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WORKOUT_TREE_SELECT, workoutRowToDoc } from '@caltracker/shared';
import type { DistanceUnit, IsoDate, Units, WorkoutDoc, WorkoutTreeRow } from '@caltracker/shared';
import { todayCacheKey } from './device-cache-keys';
import type { AnyTimeEntry } from './any-time-logic';
import { parseCachedPlan, planToSave, type CachedPlan } from './plan-cache';
import { isSignedInAs, requireMyId } from './me';
import { isPostgrestShapeError } from './network-failure';
import { supabase } from './supabase';
import { programDayOf, type PlannedWorkout } from './workouts-plan';
import { WORKOUT_DETAIL_SELECT, WORKOUT_SUMMARY_SELECT, embeddedVideoRows, resolveVideoUrls, toWorkoutSummary, type WorkoutSummary, type WorkoutSummaryRow } from './workouts';

/** What the client sees when a read fails: plain words, never the server's message. */
export const LOAD_FAILED = 'Something went wrong. Pull down to try again.';
export const SAVE_UNITS_FAILED = 'Could not save your units. Try again.';

/** Keeps the server's detail in the developer log and gives the screen plain words. */
function failed(what: string, error: { message: string }, shown: string = LOAD_FAILED): Error {
  console.warn(`[workouts] ${what}: ${error.message}`);
  // The server's error stays as `cause`, so a screen can tell no signal from a refusal (isOfflineError).
  return Object.assign(new Error(shown), { cause: error });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The user id from supabase-js's auth events (me.ts): no extra session read per request; works without signal.
const myId = (): Promise<string> => requireMyId();

function summaries(data: unknown): WorkoutSummary[] {
  // The select string is a plain constant, so supabase-js cannot infer its shape; WorkoutSummaryRow describes it.
  return (data as WorkoutSummaryRow[]).map(toWorkoutSummary);
}

function summaryQuery(clientId: string) {
  return supabase.from('workouts').select(WORKOUT_SUMMARY_SELECT).eq('client_id', clientId);
}

/** The client's workouts from `from` to `to` inclusive, by date then name. */
export async function fetchWorkoutsBetween(from: IsoDate, to: IsoDate): Promise<WorkoutSummary[]> {
  const { data, error } = await summaryQuery(await myId())
    .gte('scheduled_on', from)
    .lte('scheduled_on', to)
    .order('scheduled_on')
    .order('name');
  if (error) throw failed('workouts between', error);
  return summaries(data);
}

/** The first workout after `after` (exclusive), or null when nothing else is scheduled. */
export async function fetchNextWorkout(after: IsoDate): Promise<WorkoutSummary | null> {
  const { data, error } = await summaryQuery(await myId())
    .gt('scheduled_on', after)
    .order('scheduled_on')
    .order('name')
    .limit(1);
  if (error) throw failed('next workout', error);
  return summaries(data)[0] ?? null;
}

/** At most one workout from any date: enough for isFirstTimeClient(). */
export async function fetchAnyWorkout(): Promise<WorkoutSummary[]> {
  const { data, error } = await summaryQuery(await myId()).limit(1);
  if (error) throw failed('any workout', error);
  return summaries(data);
}

type WorkoutDetail = { doc: WorkoutDoc; scheduledOn: IsoDate; videoUrls: Record<string, string> };

/**
 * Several of the client's workouts in ONE request (Today read one request per workout). Same rows and shape as
 * fetchWorkoutDetail, in the order of `ids`; missing or not theirs are left out. If PostgREST refuses the embedded
 * videos (a shape error) it falls back to reading them one by one, as before.
 */
export async function fetchWorkoutDetails(ids: readonly string[]): Promise<WorkoutDetail[]> {
  const valid = [...new Set(ids.filter((i) => UUID.test(i)))];
  if (valid.length === 0) return [];
  if (valid.length === 1) {
    const one = await fetchWorkoutDetail(ids.find((i) => i === valid[0]) ?? '');
    return one ? [one] : [];
  }
  const me = await myId();
  const res = await supabase.from('workouts').select(`${WORKOUT_DETAIL_SELECT}, workspace_id`).in('id', valid).eq('client_id', me);
  if (res.error) {
    if (!isPostgrestShapeError(res.error)) throw failed('workout details', res.error);
    const each = await Promise.all(valid.map((i) => fetchWorkoutDetail(i)));
    return each.filter((d): d is WorkoutDetail => d !== null);
  }
  const rows = res.data as unknown as Array<WorkoutTreeRow & { workspace_id: string }>;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const doc = workoutRowToDoc(row);
    const { own, pinned } = embeddedVideoRows(row, row.workspace_id);
    return [{ doc, scheduledOn: row.scheduled_on ?? '', videoUrls: resolveVideoUrls(doc.blocks.flatMap((b) => b.exercises), own, pinned) }];
  });
}

/** One of the client's workouts with its form-video link per exercise, or null when missing or not theirs. */
export async function fetchWorkoutDetail(
  id: string,
): Promise<{ doc: WorkoutDoc; scheduledOn: IsoDate; videoUrls: Record<string, string> } | null> {
  if (!UUID.test(id)) return null;
  const me = await myId();
  // Build 18: one request. Should PostgREST ever refuse the embedded videos (a PGRST2xx shape error), the earlier
  // three-step read is used; any other failure (no signal, a refusal) fails as before.
  const one = await supabase.from('workouts').select(`${WORKOUT_DETAIL_SELECT}, workspace_id`).eq('id', id).eq('client_id', me).maybeSingle();
  if (!one.error) {
    if (!one.data) return null;
    const row = one.data as unknown as WorkoutTreeRow & { workspace_id: string };
    const doc = workoutRowToDoc(row);
    const { own, pinned } = embeddedVideoRows(row, row.workspace_id);
    return { doc, scheduledOn: row.scheduled_on ?? '', videoUrls: resolveVideoUrls(doc.blocks.flatMap((b) => b.exercises), own, pinned) };
  }
  if (!isPostgrestShapeError(one.error)) throw failed('workout detail', one.error);
  console.warn(`[workouts] workout detail (one request): ${one.error.message}`);
  const { data, error } = await supabase
    .from('workouts')
    .select(`${WORKOUT_TREE_SELECT}, workspace_id`)
    .eq('id', id)
    .eq('client_id', me)
    .maybeSingle();
  if (error) throw failed('workout detail', error);
  if (!data) return null;
  // Built by concatenation, so supabase-js cannot infer the shape; WorkoutTreeRow describes it.
  const row = data as unknown as WorkoutTreeRow & { workspace_id: string };
  const doc = workoutRowToDoc(row);
  const exercises = doc.blocks.flatMap((b) => b.exercises);
  const ids = [...new Set(exercises.map((e) => e.exerciseId))];

  let videoUrls = resolveVideoUrls(exercises, [], []);
  if (ids.length > 0) {
    const [own, pinned] = await Promise.all([
      supabase.from('exercises').select('id, youtube_url').in('id', ids),
      supabase
        .from('exercise_overrides')
        .select('exercise_id, youtube_url')
        .eq('workspace_id', row.workspace_id)
        .in('exercise_id', ids),
    ]);
    // A missing video link is never worth failing the screen over: fall back to the YouTube search.
    videoUrls = resolveVideoUrls(exercises, own.data ?? [], pinned.data ?? []);
  }
  return { doc, scheduledOn: row.scheduled_on ?? '', videoUrls };
}

/** The signed-in user's own display units. */
export async function fetchMyUnits(): Promise<Units> {
  const { data, error } = await supabase.from('profiles').select('units').eq('id', await myId()).single();
  if (error) throw failed('units', error);
  return data.units === 'kg' ? 'kg' : 'lb';
}

/** Saves the signed-in user's own display units (the database only lets anyone change their own). */
export async function setMyUnits(units: Units): Promise<void> {
  const { error } = await supabase.from('profiles').update({ units }).eq('id', await myId());
  if (error) throw failed('save units', error, SAVE_UNITS_FAILED);
}

/** The signed-in user's own distance choice ('km' / 'mi'), or null when they never picked one. */
export async function fetchMyDistanceUnit(): Promise<DistanceUnit | null> {
  const { data, error } = await supabase.from('profiles').select('distance_unit').eq('id', await myId()).single();
  if (error) throw failed('distance unit', error);
  return data.distance_unit === 'km' || data.distance_unit === 'mi' ? data.distance_unit : null;
}

/** Saves the signed-in user's own distance unit (the database only lets anyone change their own). */
export async function setMyDistanceUnit(distanceUnit: DistanceUnit): Promise<void> {
  const { error } = await supabase.from('profiles').update({ distance_unit: distanceUnit }).eq('id', await myId());
  if (error) throw failed('save distance unit', error, SAVE_UNITS_FAILED);
}

/** The name of the client's coach (the workspace owner), or null if there is none or it can't be read. */
export async function fetchMyCoachName(): Promise<string | null> {
  const { data, error } = await supabase.rpc('get_my_coach');
  if (error) return null; // Only decorates the welcome card; never block the screen on it.
  return data[0]?.coach_name ?? null;
}

// ---- The Workouts tab's plan (whole workouts, with their program week and day) -------------------------------

/** A whole workout plus the program day it was copied for and its assignment (name and start). */
const PLANNED_SELECT = `${WORKOUT_TREE_SELECT}, planned_on, any_time, from_any_time_id, program_assignments(program_name, start_date)`;

type PlannedRow = WorkoutTreeRow & {
  planned_on: string | null;
  /** Missing on rows read before shared Any time workouts. */
  any_time?: boolean | null;
  from_any_time_id?: string | null;
  program_assignments: { program_name: string; start_date: string } | null;
};

function toPlanned(row: PlannedRow): PlannedWorkout {
  const scheduledOn = row.scheduled_on ?? '';
  const assignment = row.program_assignments;
  return {
    doc: workoutRowToDoc(row),
    scheduledOn,
    programName: assignment?.program_name ?? null,
    // A copy moved to another day still stands for its program day (planned_on).
    programDay: assignment ? programDayOf(assignment.start_date, row.planned_on ?? scheduledOn) : null,
    ...(row.any_time === true ? { anyTime: true } : {}),
    ...(row.from_any_time_id ? { fromAnyTimeId: row.from_any_time_id } : {}),
  };
}

function planned(data: unknown): PlannedWorkout[] {
  // Built by concatenation, so supabase-js cannot infer the shape; PlannedRow describes it.
  return (data as PlannedRow[]).map(toPlanned);
}

function plannedQuery(clientId: string) {
  return supabase.from('workouts').select(PLANNED_SELECT).eq('client_id', clientId);
}

/** The client's whole workouts from `from` to `to` inclusive, by date then name. */
export async function fetchPlannedBetween(from: IsoDate, to: IsoDate): Promise<PlannedWorkout[]> {
  const { data, error } = await plannedQuery(await myId())
    .gte('scheduled_on', from)
    .lte('scheduled_on', to)
    .order('scheduled_on')
    .order('name');
  if (error) throw failed('planned between', error);
  return planned(data);
}

/** The next `limit` workouts after `after` (exclusive): the Workouts tab's "Coming up". */
export async function fetchComingUp(after: IsoDate, limit = 3): Promise<PlannedWorkout[]> {
  const { data, error } = await plannedQuery(await myId())
    .gt('scheduled_on', after)
    .order('scheduled_on')
    .order('name')
    .limit(limit);
  if (error) throw failed('coming up', error);
  return planned(data);
}

/** One of the client's workouts for the Preview, or null when missing or not theirs. */
export async function fetchPlannedWorkout(id: string): Promise<PlannedWorkout | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await plannedQuery(await myId()).eq('id', id).maybeSingle();
  if (error) throw failed('planned workout', error);
  return data ? toPlanned(data) : null;
}

/**
 * The workouts the coach shared with the client with no day (the Workouts tab's "Any time" list), newest shared first,
 * with their plans so Preview and Start work from the saved copy. Taken-back ones are left out.
 */
export async function fetchAnyTimeItems(): Promise<AnyTimeEntry[]> {
  const { data, error } = await supabase
    .from('workouts')
    .select(`${WORKOUT_TREE_SELECT}, created_at`)
    .eq('client_id', await myId())
    .eq('any_time', true)
    .is('taken_back_at', null)
    .order('created_at', { ascending: false });
  if (error) throw failed('any time workouts', error);
  // Built by concatenation, so supabase-js cannot infer the shape; WorkoutTreeRow describes it.
  return (data as unknown as Array<WorkoutTreeRow & { created_at: string }>).map((row) => ({ doc: workoutRowToDoc(row), createdAt: row.created_at }));
}

export type { CachedPlan } from './plan-cache';

// Under the Today prefix, so Sign out forgets it (device-cache-keys).
const planKey = (userId: string) => todayCacheKey('workoutsPlan', userId);

/**
 * Saves a whole week (plan, Coming up, logs, extras, Any time: plan-cache.ts) under `userId`'s own key, with the time.
 * False, and nothing written, once that person has signed out or someone else has signed in (Sign out forgot the copy;
 * it must stay forgotten). A write the phone refuses throws, so week-warm.ts can wait before it tries again.
 */
export async function cachePlanFor(userId: string, plan: Omit<CachedPlan, 'savedAt'>): Promise<boolean> {
  if (!isSignedInAs(userId)) return false;
  await AsyncStorage.setItem(planKey(userId), JSON.stringify({ ...plan, savedAt: Date.now() }));
  return true;
}

/**
 * The Workouts tab's own save after a load that began while `userId` was signed in. `whole`: every part was read from
 * the server just now. A week with a part filled in from the saved copy is kept without a time and never replaces a
 * whole one (planToSave). Never throws: the copy on the phone is a convenience.
 */
export async function saveLoadedPlan(userId: string, plan: Omit<CachedPlan, 'savedAt'>, whole: boolean): Promise<void> {
  try {
    if (whole) {
      await cachePlanFor(userId, plan);
      return;
    }
    if (!isSignedInAs(userId)) return;
    const next = planToSave(plan, false, parseCachedPlan(await AsyncStorage.getItem(planKey(userId))), Date.now());
    if (!next || !isSignedInAs(userId)) return;
    await AsyncStorage.setItem(planKey(userId), JSON.stringify(next));
  } catch {
    // the copy on the phone is a convenience
  }
}

/** The saved plan, or null when there is none or it is unreadable. */
export async function readCachedPlan(): Promise<CachedPlan | null> {
  try {
    return parseCachedPlan(await AsyncStorage.getItem(planKey(await myId())));
  } catch {
    return null;
  }
}
