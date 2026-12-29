// Server calls for workout logging, plus the phone-side caches that let a workout start with poor signal.
// Writes go only through save_workout_log (clients have no write privilege on the log tables). Reads are
// limited by RLS to the signed-in client's own logs while they are still a client.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  LOG_STATUSES,
  addDays,
  LOG_TREE_SELECT,
  WorkoutDoc,
  logRowToDoc,
  parseWorkoutDocLenient,
  progressionHistoryFromRows,
  type AnyTimeSession,
  type Database,
  type IsoDate,
  type LogStatus,
  type LogTreeRow,
  type ProgressionHistory,
  type SetType,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import type { WorkoutComment } from './coach-tab';
import { extrasForDays, isExtraLog, type ExtraLog } from './extra-logs';
import type { SaveLogResult } from './log-sync';
import { isPausedRefusal, reportPausedRefusal } from './access';
import { requireMyId } from './me';
import { fetchMyHoldFlags } from './my-flags-api';
import { supabase } from './supabase';

type SaveArgs = Database['public']['Functions']['save_workout_log']['Args'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Keeps the server's message (so log-sync can tell a dropped connection, e.g. "TypeError: Network request
 * failed", from a refusal), its SQLSTATE code and its hint (save_workout_log's 'not_a_client', see
 * log-sync isNotAClient), and logs it for developers. Screens show their own plain words, never this.
 */
function failed(what: string, error: { message: string; code?: string; hint?: string }): Error {
  console.warn(`[logs] ${what}: ${error.message}`);
  // Coach billing: the coach paused this account. Show the paused screen now; the log stays and is sent later.
  if (isPausedRefusal(error)) reportPausedRefusal();
  return Object.assign(new Error(`${what}: ${error.message}`), { code: error.code, hint: error.hint });
}

// The user id from supabase-js's auth events (me.ts): no extra session read per request; works without signal.
const myId = (): Promise<string> => requireMyId();

function parseSaveResult(data: unknown): SaveLogResult {
  const r = (data ?? {}) as { applied?: unknown; revision?: unknown; status?: unknown; loggedByOther?: unknown };
  if (
    typeof r.applied !== 'boolean' ||
    typeof r.revision !== 'number' ||
    !LOG_STATUSES.includes(r.status as LogStatus)
  ) {
    throw new Error('save_workout_log: unexpected response');
  }
  const result: SaveLogResult = { applied: r.applied, revision: r.revision, status: r.status as LogStatus };
  // The coach logs this workout now (single active logger): adopt, never push.
  if (r.loggedByOther === true) result.loggedByOther = true;
  return result;
}

/** Uploads the whole log. Refusals (stale or locked) come back as applied=false, not as an error. */
export async function saveLog(doc: WorkoutLogDoc): Promise<SaveLogResult> {
  const { data, error } = await supabase.rpc('save_workout_log', { p_doc: doc as unknown as SaveArgs['p_doc'] });
  if (error) throw failed('save_workout_log', error);
  return parseSaveResult(data);
}

/** The server's copy of one of the client's logs, or null when it is missing or not readable. */
export async function fetchLog(id: string): Promise<WorkoutLogDoc | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await supabase.from('workout_logs').select(LOG_TREE_SELECT).eq('id', id).maybeSingle();
  if (error) throw failed('fetch log', error);
  if (!data) return null;
  // Built by concatenation, so supabase-js cannot infer the shape; LogTreeRow describes it.
  return logRowToDoc(data as unknown as LogTreeRow);
}

/** The client's last finished logs, newest first, in one read (the preview's History). Throws when the server can't be reached. */
export async function fetchRecentFinishedLogs(limit: number): Promise<WorkoutLogDoc[]> {
  const { data, error } = await supabase
    .from('workout_logs')
    .select(LOG_TREE_SELECT)
    .eq('status', 'completed')
    .not('finished_at', 'is', null)
    .order('finished_at', { ascending: false })
    .limit(limit);
  if (error) throw failed('recent logs', error);
  return (data as unknown as LogTreeRow[]).map(logRowToDoc);
}

/** How many earlier workouts the summary's progress recap reads (each exercise's last time is usually among them). */
const RECAP_LOGS = 40;

/**
 * The summary's progress recap (head coach #46): the client's finished logs before `log` — the last RECAP_LOGS, plus
 * the last one of the same planned workout and the last one with the same name (the previous time this workout was
 * done) when they are older. `complete`: the first read was not cut short, so an exercise missing from the logs was
 * never done before (otherwise the recap shows no badge for it, never a false "First time"). Read through RLS (only
 * the client's own logs). Throws when the server can't be reached.
 */
export async function fetchEarlierLogs(log: WorkoutLogDoc): Promise<{ logs: WorkoutLogDoc[]; complete: boolean }> {
  const before = log.finishedAt ?? log.lastActivityAt;
  const me = await myId();
  const base = () =>
    supabase
      .from('workout_logs')
      .select(LOG_TREE_SELECT)
      .eq('client_id', me)
      .eq('status', 'completed')
      .neq('id', log.id)
      .lt('finished_at', before)
      .order('finished_at', { ascending: false });
  const [recent, same, plan] = await Promise.all([
    base().limit(RECAP_LOGS),
    base().eq('name', log.name).limit(1),
    log.workoutId ? base().eq('workout_id', log.workoutId).limit(1) : null,
  ]);
  if (recent.error) throw failed('earlier logs', recent.error);
  if (same.error) throw failed('earlier logs', same.error);
  if (plan?.error) throw failed('earlier logs', plan.error);
  // Built by concatenation, so supabase-js cannot infer the shape; LogTreeRow describes it.
  const recentRows = recent.data as unknown as LogTreeRow[];
  const rows = [...recentRows, ...(same.data as unknown as LogTreeRow[]), ...((plan?.data ?? []) as unknown as LogTreeRow[])];
  const seen = new Set<string>();
  const logs = rows.map(logRowToDoc).filter((l) => !seen.has(l.id) && Boolean(seen.add(l.id)));
  return { logs, complete: recentRows.length < RECAP_LOGS };
}

/**
 * Who logs one of the client's logs now, and its status (workout_logs.logged_by, status), or null when it is missing or
 * not readable. Throws when the server can't be reached.
 */
export async function fetchLogHolder(id: string): Promise<{ loggedBy: string | null; status: LogStatus } | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await supabase.from('workout_logs').select('logged_by, status').eq('id', id).maybeSingle();
  if (error) throw failed('log holder', error);
  return data ? { loggedBy: data.logged_by, status: data.status } : null;
}

export type LastResultSet = {
  setType: SetType;
  actualReps: number | null;
  actualWeightKg: number | null;
  actualDurationS: number | null;
  actualDistanceM: number | null;
  /** Cardio: done incline % and machine level. Missing from an older server's or an offline copy's rows. */
  actualInclinePct?: number | null;
  actualLevel?: number | null;
  /** The plan's weight for the set in that session. Missing from an older server's rows. */
  targetWeightKg?: number | null;
};
/** Per exercise id: the completed sets from the most recent finished log that has any ("Last time: …"). */
export type LastResults = Record<string, { finishedAt: string; sets: LastResultSet[] }>;

const numOrNull = (v: number | string | null): number | null => (v === null ? null : Number(v));

export async function fetchLastResults(exerciseIds: string[]): Promise<LastResults> {
  const ids = [...new Set(exerciseIds)].filter((id) => UUID.test(id));
  if (ids.length === 0) return {};
  const { data, error } = await supabase.rpc('last_results', { p_exercise_ids: ids });
  if (error) throw failed('last results', error);
  const out: LastResults = {};
  // The function returns rows already ordered by exercise, then block, exercise and set position.
  // Numeric columns may arrive as strings and any actual may be null, whatever the generated types say.
  for (const row of data as Array<Record<string, unknown>>) {
    const exerciseId = row.exercise_id as string;
    const entry = (out[exerciseId] ??= { finishedAt: row.finished_at as string, sets: [] });
    entry.sets.push({
      setType: row.set_type as SetType,
      actualReps: numOrNull(row.actual_reps as number | null),
      actualWeightKg: numOrNull(row.actual_weight_kg as number | string | null),
      actualDurationS: numOrNull(row.actual_duration_s as number | null),
      actualDistanceM: numOrNull(row.actual_distance_m as number | string | null),
      ...(row.actual_incline_pct !== undefined ? { actualInclinePct: numOrNull(row.actual_incline_pct as number | string | null) } : {}),
      ...(row.actual_level !== undefined ? { actualLevel: numOrNull(row.actual_level as number | null) } : {}),
      ...(row.target_weight_kg !== undefined ? { targetWeightKg: numOrNull(row.target_weight_kg as number | string | null) } : {}),
    });
  }
  return out;
}

/**
 * Auto progression: the client's last two finished sessions of these exercises for one planned workout
 * (progression_history), for the shared nextSuggestion. Empty when the workout's program has Auto progression off,
 * the workout isn't from a program, or the id isn't a uuid. The client's open flags come with it (they hold weight
 * increases); if they can't be read it throws, so nothing is suggested.
 */
export async function fetchProgression(workoutId: string, exerciseIds: string[]): Promise<ProgressionHistory> {
  const ids = [...new Set(exerciseIds)].filter((id) => UUID.test(id));
  if (!UUID.test(workoutId) || ids.length === 0) return {};
  const { data, error } = await supabase.rpc('progression_history', { p_workout_id: workoutId, p_exercise_ids: ids });
  if (error) throw failed('progression', error);
  if (!data?.length) return {};
  const workout = await supabase.from('workouts').select('workspace_id').eq('id', workoutId).maybeSingle();
  if (workout.error) throw failed('progression', workout.error);
  if (!workout.data) return {};
  return progressionHistoryFromRows(data, await fetchMyHoldFlags(workout.data.workspace_id));
}

/**
 * The client's log in progress on the server, if any, and who logs it (workout_logs.logged_by: the client, or the coach
 * logging it for them). Used before starting a new one when the phone has none (another phone, or a reinstall), so
 * Start resumes it instead of colliding with the one-in-progress rule, and never adopts one the coach holds.
 */
export async function fetchInProgressLogHeld(): Promise<{ log: WorkoutLogDoc; loggedBy: string | null } | null> {
  const { data, error } = await supabase
    .from('workout_logs')
    .select(`${LOG_TREE_SELECT}, logged_by`)
    .eq('client_id', await myId())
    .eq('status', 'in_progress')
    .maybeSingle();
  if (error) throw failed('log in progress', error);
  if (!data) return null;
  const row = data as unknown as LogTreeRow & { logged_by?: string | null };
  return { log: logRowToDoc(row), loggedBy: typeof row.logged_by === 'string' ? row.logged_by : null };
}

/** The client's log in progress on the server, if any (see fetchInProgressLogHeld). */
export async function fetchInProgressLog(): Promise<WorkoutLogDoc | null> {
  return (await fetchInProgressLogHeld())?.log ?? null;
}

export type LogComment = { id: string; authorId: string | null; body: string; createdAt: string };

/** The coach's comments on a log, oldest first. */
export async function fetchComments(logId: string): Promise<LogComment[]> {
  if (!UUID.test(logId)) return [];
  const { data, error } = await supabase
    .from('workout_log_comments')
    .select('id, author_id, body, created_at')
    .eq('log_id', logId)
    .order('created_at');
  if (error) throw failed('comments', error);
  return data.map((c) => ({ id: c.id, authorId: c.author_id, body: c.body, createdAt: c.created_at }));
}

/** The coach's latest comments on any of the client's workouts, newest first, for the chat (RLS: own logs only). */
export async function fetchMyWorkoutComments(limit = 50): Promise<WorkoutComment[]> {
  const me = await myId();
  const { data, error } = await supabase
    .from('workout_log_comments')
    .select('id, log_id, author_id, body, created_at, workout_logs(name, started_at, finished_at)')
    .eq('client_id', me)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw failed('workout comments', error);
  return data.flatMap((c) =>
    // A client never comments; the check keeps the card to the coach's words whatever the data says.
    c.workout_logs && c.author_id !== me
      ? [{
          id: c.id,
          logId: c.log_id,
          body: c.body,
          createdAt: c.created_at,
          workoutName: c.workout_logs.name,
          workoutAt: c.workout_logs.finished_at ?? c.workout_logs.started_at,
        }]
      : [],
  );
}

export type LogForDay = {
  id: string;
  workoutId: string;
  scheduledOn: IsoDate;
  status: LogStatus;
  name: string;
  startedAt: string;
  finishedAt: string | null;
  lastActivityAt: string;
  /** Who logs it (workout_logs.logged_by): the client, or their coach logging it for them (LG5). Missing in old caches. */
  loggedBy?: string | null;
};

/**
 * The client's logs of planned workouts scheduled from `from` to `to` inclusive, for "Done ✓" and "Resume".
 * Matched by the planned workout's scheduled_on, never by finished_at's UTC date. Discarded logs are left out.
 */
export async function fetchLogsForDays(from: IsoDate, to: IsoDate): Promise<LogForDay[]> {
  const { data, error } = await supabase
    .from('workout_logs')
    .select('id, workout_id, status, name, started_at, finished_at, last_activity_at, logged_by, workouts!inner(scheduled_on)')
    .eq('client_id', await myId())
    .neq('status', 'discarded')
    .gte('workouts.scheduled_on', from)
    .lte('workouts.scheduled_on', to);
  if (error) throw failed('logs for days', error);
  const out: LogForDay[] = [];
  for (const row of data) {
    const scheduledOn = row.workouts.scheduled_on;
    if (row.workout_id === null || scheduledOn === null) continue;
    out.push({
      id: row.id,
      workoutId: row.workout_id,
      scheduledOn,
      status: row.status,
      name: row.name,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      lastActivityAt: row.last_activity_at,
      loggedBy: row.logged_by,
    });
  }
  return out;
}

/**
 * The client's extra workouts (no planned workout, none replaced: extra-logs.ts) on the days from `from` to `to` in the
 * phone's time zone, in progress or finished, oldest first. fetchLogsForDays can't see them: they have no planned day.
 */
export async function fetchExtraLogs(from: IsoDate, to: IsoDate): Promise<ExtraLog[]> {
  // A day either side covers every time zone; extrasForDays keeps the phone's own days. Plain dates (midnight in the
  // database's zone, UTC): a time's colons would need quoting inside or().
  const lo = addDays(from, -1);
  const hi = addDays(to, 2);
  const { data, error } = await supabase
    .from('workout_logs')
    .select('id, name, status, started_at, finished_at, last_activity_at, logged_by, any_time_workout_id')
    .eq('client_id', await myId())
    .is('workout_id', null)
    .is('replaces_workout_id', null)
    .in('status', ['in_progress', 'completed'])
    .or(`and(finished_at.gte.${lo},finished_at.lt.${hi}),and(finished_at.is.null,started_at.gte.${lo},started_at.lt.${hi})`);
  if (error) throw failed('extra logs', error);
  const rows = data.flatMap((r): ExtraLog[] =>
    r.status === 'in_progress' || r.status === 'completed'
      ? [{
          id: r.id,
          name: r.name,
          status: r.status,
          startedAt: r.started_at,
          finishedAt: r.finished_at,
          lastActivityAt: r.last_activity_at,
          loggedBy: r.logged_by,
          ...(r.any_time_workout_id ? { anyTimeWorkoutId: r.any_time_workout_id } : {}),
        }]
      : [],
  );
  return extrasForDays(rows, { log: null }, from, to);
}

/**
 * The client's sessions of these shared "Any time" workouts, going or finished (discarded ones never count), for the
 * list's "In progress" and "Done 2 times · Last: today". Matched by the link on the log, so a session the server put on
 * a planned day is counted too.
 */
export async function fetchAnyTimeSessions(itemIds: readonly string[]): Promise<AnyTimeSession[]> {
  const ids = itemIds.filter((id) => UUID.test(id));
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('workout_logs')
    .select('id, any_time_workout_id, workout_id, status, started_at, finished_at')
    .eq('client_id', await myId())
    .in('any_time_workout_id', ids)
    .in('status', ['in_progress', 'completed']);
  if (error) throw failed('any time sessions', error);
  return data.flatMap((r): AnyTimeSession[] =>
    r.any_time_workout_id && (r.status === 'in_progress' || r.status === 'completed')
      ? [{ id: r.id, anyTimeWorkoutId: r.any_time_workout_id, workoutId: r.workout_id, status: r.status, startedAt: r.started_at, finishedAt: r.finished_at }]
      : [],
  );
}

const todayLogsKey = (userId: string) => `caltracker.todayLogs.${userId}`;

/**
 * Keeps today's logs (from fetchLogsForDays) and extra workouts (fetchExtraLogs) on the phone, so Today offline still
 * shows Done ✓ and Resume.
 */
export async function cacheTodayLogs(today: IsoDate, logs: LogForDay[], extras: ExtraLog[] = []): Promise<void> {
  await AsyncStorage.setItem(todayLogsKey(await myId()), JSON.stringify({ date: today, logs, extras }));
}

/** Today's cached extra workouts, or none when they are from another day or unreadable. */
export async function readCachedTodayExtras(today: IsoDate): Promise<ExtraLog[]> {
  try {
    const raw = await AsyncStorage.getItem(todayLogsKey(await myId()));
    if (raw === null) return [];
    const value = JSON.parse(raw) as { date?: unknown; extras?: unknown };
    return value.date === today && Array.isArray(value.extras) ? value.extras.filter(isExtraLog) : [];
  } catch {
    return []; // a cache miss is never worth failing the screen over
  }
}

/** Today's cached logs, or none when they are from another day or unreadable. */
export async function readCachedTodayLogs(today: IsoDate): Promise<LogForDay[]> {
  try {
    const raw = await AsyncStorage.getItem(todayLogsKey(await myId()));
    if (raw === null) return [];
    const value = JSON.parse(raw) as { date?: unknown; logs?: unknown };
    if (value.date !== today || !Array.isArray(value.logs)) return [];
    return value.logs.filter(
      (l): l is LogForDay =>
        typeof l === 'object' &&
        l !== null &&
        typeof (l as LogForDay).id === 'string' &&
        typeof (l as LogForDay).workoutId === 'string' &&
        LOG_STATUSES.includes((l as LogForDay).status) &&
        typeof (l as LogForDay).startedAt === 'string' &&
        typeof (l as LogForDay).lastActivityAt === 'string',
    );
  } catch {
    return []; // a cache miss is never worth failing the screen over
  }
}

/** What the workout detail screen needs to start a workout (the shape fetchWorkoutDetail returns). */
export type CachedDetail = { doc: WorkoutDoc; scheduledOn: IsoDate; videoUrls: Record<string, string> };

const detailKey = (userId: string) => `caltracker.todayDetail.${userId}`;

/** Keeps today's workouts on the phone, replacing any earlier day's, so Start works with poor signal. */
export async function cacheTodayDetail(today: IsoDate, details: CachedDetail[]): Promise<void> {
  const value = { date: today, details: Object.fromEntries(details.map((d) => [d.doc.id, d])) };
  await AsyncStorage.setItem(detailKey(await myId()), JSON.stringify(value));
}

async function readCache(today: IsoDate): Promise<Record<string, CachedDetail>> {
  const raw = await AsyncStorage.getItem(detailKey(await myId()));
  if (raw === null) return {};
  const value = JSON.parse(raw) as { date?: unknown; details?: Record<string, CachedDetail> };
  return value.date === today && typeof value.details === 'object' && value.details !== null ? value.details : {};
}

function validDetail(hit: CachedDetail | undefined): CachedDetail | null {
  if (!hit || typeof hit.scheduledOn !== 'string') return null;
  const doc = parseWorkoutDocLenient(hit.doc);
  if (!doc.success) return null;
  const videoUrls = typeof hit.videoUrls === 'object' && hit.videoUrls !== null ? hit.videoUrls : {};
  return { doc: doc.data, scheduledOn: hit.scheduledOn, videoUrls };
}

/** Every workout cached for today, by name, for showing Today without signal. Empty on any failure. */
export async function readCachedToday(today: IsoDate): Promise<CachedDetail[]> {
  try {
    return Object.values(await readCache(today))
      .map(validDetail)
      .filter((d): d is CachedDetail => d !== null)
      .sort((a, b) => a.doc.name.localeCompare(b.doc.name));
  } catch {
    return [];
  }
}

/** Today's cached copy of a workout, or null when it is not cached, from another day, or unreadable. */
export async function readCachedDetail(today: IsoDate, workoutId: string): Promise<CachedDetail | null> {
  try {
    return validDetail((await readCache(today))[workoutId]);
  } catch {
    return null; // a cache miss is never worth failing the screen over
  }
}
