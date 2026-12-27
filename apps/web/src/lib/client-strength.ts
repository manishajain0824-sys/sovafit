import type { SupabaseClient } from '@supabase/supabase-js';
import { LOG_TREE_SELECT, logRowToDoc, safeTimeZone, strengthExercises, strengthSeriesAll } from '@caltracker/shared';
import type { Database, LogTreeRow, StrengthPoint, WorkoutLogDoc } from '@caltracker/shared';

/**
 * `weightPerSide`: present (true) when the lift was last logged as Weight per side, so its weights are the plates on
 * each side. The numbers are compared as logged (per side), not doubled (only the total weight lifted doubles them).
 */
export type ClientStrength = Array<{ exerciseId: string; name: string; points: StrengthPoint[]; weightPerSide?: true }>;

/** Whether the newest log (logs come newest first) that has the exercise logged it as Weight per side. */
function lastLoggedPerSide(logs: readonly WorkoutLogDoc[], exerciseId: string): boolean {
  for (const log of logs) {
    const ex = log.blocks.flatMap((b) => b.exercises).find((e) => e.exerciseId === exerciseId);
    if (ex) return ex.weightPerSide === true;
  }
  return false;
}

/** Each lift's series (or just `onlyExerciseId`'s), with workout days read in the client's own time zone (as the phone does). */
export function buildStrength(logs: readonly WorkoutLogDoc[], timeZone: string, onlyExerciseId?: string): ClientStrength {
  const series = strengthSeriesAll(logs, timeZone);
  return strengthExercises(logs)
    .filter((e) => onlyExerciseId === undefined || e.exerciseId === onlyExerciseId)
    .map((e) => ({
      ...e,
      points: series.get(e.exerciseId) ?? [],
      ...(lastLoggedPerSide(logs, e.exerciseId) ? { weightPerSide: true as const } : {}),
    }));
}

/** The client's estimated-1RM series for every lift they have done, read through the coach's own session. */
export async function loadClientStrength(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string): Promise<ClientStrength> {
  return (await loadClientStrengthIn(supabase, workspaceId, clientId)).exercises;
}

/**
 * The same series and the client's time zone (Metrics' Strength: "today" and workout days are the client's own). Every
 * finished workout is read, page by page: "since the first session", the heaviest weight and the list of lifts are
 * all-time numbers, so the newest few hundred workouts are not enough for a long-time client.
 */
export async function loadClientStrengthIn(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
  onlyExerciseId?: string,
): Promise<{ exercises: ClientStrength; timeZone: string }> {
  const [rows, profile] = await Promise.all([
    readFinishedLogs(supabase, workspaceId, clientId),
    supabase.from('profiles').select('time_zone').eq('id', clientId).maybeSingle(),
  ]);
  // A profile the coach cannot read (or a bad zone) falls back to UTC.
  const timeZone = safeTimeZone(profile.data?.time_zone);
  return { exercises: buildStrength(rows.map(logRowToDoc), timeZone, onlyExerciseId), timeZone };
}

/** Workouts read per request (the lists and one exercise's page). */
export const EXERCISE_LOG_PAGE = 300;
/** A stop for a read that never ends (30,000 workouts with one exercise): it throws, it never shows a part. */
const EXERCISE_LOG_MAX_PAGES = 100;

/**
 * Every row of a paged read: asks for page after page (`from`, `size`) until one comes back short. Rows are kept once
 * by id (a workout finished while reading shifts the pages by one).
 */
export async function readAllPages<T extends { id: string }>(page: (from: number, size: number) => Promise<T[]>, size = EXERCISE_LOG_PAGE): Promise<T[]> {
  const seen = new Map<string, T>();
  for (let n = 0; n < EXERCISE_LOG_MAX_PAGES; n++) {
    const rows = await page(n * size, size);
    for (const r of rows) if (!seen.has(r.id)) seen.set(r.id, r);
    if (rows.length < size) return [...seen.values()];
  }
  throw new Error('Could not load strength history: too many workouts to read.');
}

/**
 * Every finished workout of the client, newest first, however many there are; with `exerciseId`, only the workouts
 * that have that exercise (the second, inner embed only filters; the first still returns each whole log).
 */
async function readFinishedLogs(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string, exerciseId?: string): Promise<LogTreeRow[]> {
  return readAllPages(async (from, size) => {
    const all = supabase
      .from('workout_logs')
      .select(exerciseId === undefined ? LOG_TREE_SELECT : `${LOG_TREE_SELECT}, only:log_blocks!inner(log_exercises!inner(exercise_id))`)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .eq('status', 'completed');
    const { data, error } = await (exerciseId === undefined ? all : all.eq('only.log_exercises.exercise_id', exerciseId))
      .order('finished_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + size - 1);
    if (error) throw new Error(`Could not load strength history: ${error.message}`);
    // Built by concatenation, so supabase-js cannot infer the shape; LogTreeRow describes it.
    return data as unknown as LogTreeRow[];
  });
}

/**
 * One exercise's whole history for its own page (Metrics › Strength › exercise): every finished workout that has the
 * exercise, however many there are, so "All" and the session list miss nothing. Only the workouts with the exercise
 * are read here.
 */
export async function loadExerciseStrength(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
  exerciseId: string,
): Promise<{ exercise: ClientStrength[number] | null; timeZone: string }> {
  const [rows, profile] = await Promise.all([
    readFinishedLogs(supabase, workspaceId, clientId, exerciseId),
    supabase.from('profiles').select('time_zone').eq('id', clientId).maybeSingle(),
  ]);
  const timeZone = safeTimeZone(profile.data?.time_zone);
  return { exercise: buildStrength(rows.map(logRowToDoc), timeZone, exerciseId)[0] ?? null, timeZone };
}
