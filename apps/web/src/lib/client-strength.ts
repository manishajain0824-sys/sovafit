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

/**
 * A client's finished workouts as last read, and the mark of the server's state they were read at. `answered`: the
 * read has come back (a failed one is not kept at all).
 */
type KeptHistory = { mark: string; readAt: number; logs: Promise<WorkoutLogDoc[]>; answered: boolean };
/**
 * Kept in memory only, under the connection they were read with (so nothing outlives a sign-in made with another one,
 * and a server request never shares with the next) and the coach, workspace and client they belong to.
 */
const keptHistory = new WeakMap<SupabaseClient<Database>, Map<string, KeptHistory>>();
/** How many clients' histories one connection keeps: the ones opened last. */
const KEPT_CLIENTS = 3;
/**
 * The longest a history is kept without a new read. The mark sees every change of a finished workout, but not a change
 * beside it (a lift of the workspace renamed): that one shows after this long at most.
 */
const KEPT_MS = 5 * 60_000;
/**
 * The longest a reload waits with a read that has not answered yet (reloads at the same moment share one read). A
 * read that hangs without an error would otherwise hold every reload of the tab for the five minutes above.
 */
const UNANSWERED_MS = 20_000;

/**
 * The mark of a client's finished workouts: how many there are and which one changed last, and when. A finished
 * workout added, changed (every change of a workout moves its `updated_at`), reopened or removed gives another mark.
 * Null when the server gives no count: then nothing is kept.
 */
async function finishedLogsMark(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string): Promise<string | null> {
  const { data, count, error } = await supabase
    .from('workout_logs')
    .select('id, updated_at', { count: 'exact' })
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .eq('status', 'completed')
    .order('updated_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1);
  if (error) throw new Error(`Could not load strength history: ${error.message}`);
  if (typeof count !== 'number') return null;
  return `${count}|${data[0]?.id ?? ''}|${data[0]?.updated_at ?? ''}`;
}

/**
 * The client's estimated-1RM series for every lift they have done, read through the coach's own session, for the
 * Training tab. That tab loads again whenever something changes (every few seconds while the client trains), so the
 * whole history is read once and kept: a reload asks only for the mark, and reads the workouts again when a finished
 * one was added, changed, reopened or removed, or after five minutes. The mark is asked before the workouts, never beside them: workouts read
 * before a change must not be kept under the mark from after it.
 */
export async function loadClientStrength(supabase: SupabaseClient<Database>, coach: { workspaceId: string; userId: string }, clientId: string): Promise<ClientStrength> {
  const { workspaceId, userId } = coach;
  const [mark, profile] = await Promise.all([
    finishedLogsMark(supabase, workspaceId, clientId),
    supabase.from('profiles').select('time_zone').eq('id', clientId).maybeSingle(),
  ]);
  const read = () => readFinishedLogs(supabase, workspaceId, clientId).then((rows) => rows.map(logRowToDoc));
  // A profile the coach cannot read (or a bad zone) falls back to UTC.
  const timeZone = safeTimeZone(profile.data?.time_zone);
  if (mark === null) return buildStrength(await read(), timeZone);

  const mine = keptHistory.get(supabase) ?? new Map<string, KeptHistory>();
  keptHistory.set(supabase, mine);
  const key = JSON.stringify([userId, workspaceId, clientId]);
  let kept = mine.get(key);
  const now = Date.now();
  if (!kept || kept.mark !== mark || now - kept.readAt > (kept.answered ? KEPT_MS : UNANSWERED_MS)) {
    const fresh: KeptHistory = { mark, readAt: now, logs: read(), answered: false };
    kept = fresh;
    fresh.logs.then(
      () => void (fresh.answered = true),
      // A read that failed is not kept (unless a newer one has taken its place meanwhile).
      () => void (mine.get(key) === fresh && mine.delete(key)),
    );
  }
  // Last opened, last dropped.
  mine.delete(key);
  mine.set(key, kept);
  for (const oldest of mine.keys()) {
    if (mine.size <= KEPT_CLIENTS) break;
    mine.delete(oldest);
  }
  return buildStrength(await kept.logs, timeZone);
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

/** The last workout of a page: the next page is the workouts after it in the read's order (newest first, then the id backwards). */
export type LogCursor = { finishedAt: string; id: string };

/**
 * Every row of a paged read: asks for page after page, each one the `size` workouts after the last one of the page
 * before (`after`; null for the first), until one comes back short. Not by counting rows from the top: a workout
 * finished or reopened while reading would move every later row by one, and one would be read twice or not at all.
 * Rows are kept once by id.
 */
export async function readAllPages<T extends { id: string; finished_at: string | null }>(
  page: (after: LogCursor | null, size: number) => Promise<T[]>,
  size = EXERCISE_LOG_PAGE,
): Promise<T[]> {
  const seen = new Map<string, T>();
  let after: LogCursor | null = null;
  for (let n = 0; n < EXERCISE_LOG_MAX_PAGES; n++) {
    const rows = await page(after, size);
    for (const r of rows) if (!seen.has(r.id)) seen.set(r.id, r);
    const last = rows.at(-1);
    if (!last || rows.length < size) return [...seen.values()];
    // A finished workout always has its finish time (a check on the table): without one there is no "after".
    if (!last.finished_at) throw new Error('Could not load strength history: a finished workout has no finish time.');
    after = { finishedAt: last.finished_at, id: last.id };
  }
  throw new Error('Could not load strength history: too many workouts to read.');
}

/**
 * Every finished workout of the client, newest first, however many there are; with `exerciseId`, only the workouts
 * that have that exercise (the second, inner embed only filters; the first still returns each whole log).
 */
async function readFinishedLogs(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string, exerciseId?: string): Promise<LogTreeRow[]> {
  return readAllPages(async (after, size) => {
    const all = supabase
      .from('workout_logs')
      .select(exerciseId === undefined ? LOG_TREE_SELECT : `${LOG_TREE_SELECT}, only:log_blocks!inner(log_exercises!inner(exercise_id))`)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .eq('status', 'completed');
    const wanted = exerciseId === undefined ? all : all.eq('only.log_exercises.exercise_id', exerciseId);
    // The time as the server wrote it (to the microsecond), in quotes: it holds ":" and "+".
    const { data, error } = await (after === null ? wanted : wanted.or(`finished_at.lt."${after.finishedAt}",and(finished_at.eq."${after.finishedAt}",id.lt.${after.id})`))
      .order('finished_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(size);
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
