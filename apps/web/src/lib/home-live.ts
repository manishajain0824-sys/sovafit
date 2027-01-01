import type { SupabaseClient } from '@supabase/supabase-js';
import { AUTO_FINISH_IDLE_MS, LOG_TREE_SELECT, amrapOnlyText, logRowToDoc, logSetCount, setRangeNumber } from '@caltracker/shared';
import type { Database, LogTreeRow } from '@caltracker/shared';

/** A workout someone is logging right now, with how far through it they are. */
export type LiveLog = {
  id: string;
  clientId: string;
  name: string;
  startedAt: string;
  lastActivityAt: string;
  /**
   * Sets done and the total by the shared rule (every tickable row; a pick-one group still to choose is a range):
   * `total` is its most (for the bar), `totalText` "19" or "18–19", as the client's app says it.
   */
  done: number;
  total: number;
  totalText: string;
  /** Set for a workout with no sets to count (only AMRAPs): its rounds, said instead of "0 of 0 sets". */
  amrapText?: string;
  /** Who is logging it (the client on their phone, or a coach in person); null for an old row. */
  loggedBy: string | null;
  /** The planned workout it logs (the coach's logger opens on it); null for one the client added. */
  workoutId: string | null;
};

/** A client's workout in progress, as a Today row needs it to pick its button. */
export type ClientLiveLog = Pick<LiveLog, 'id' | 'loggedBy' | 'workoutId'>;

/** Every workout in progress in the workspace (or of one client), in one query (Home's "Training now"). */
export async function loadLiveLogs(supabase: SupabaseClient<Database>, workspaceId: string, clientId?: string): Promise<LiveLog[]> {
  let query = supabase
    .from('workout_logs')
    .select(`client_id, logged_by, ${LOG_TREE_SELECT}`)
    .eq('workspace_id', workspaceId)
    .eq('status', 'in_progress');
  if (clientId) query = query.eq('client_id', clientId);
  const { data, error } = await query.limit(200);
  if (error) throw new Error(`Could not load workouts in progress: ${error.message}`);
  // The select string is built by concatenation, so supabase-js cannot infer its shape; LogTreeRow describes it.
  const rows = (data ?? []) as unknown as (LogTreeRow & { client_id: string; logged_by: string | null })[];
  return rows.map((row) => {
    const doc = logRowToDoc(row);
    const { done, total } = logSetCount(doc);
    const amrap = amrapOnlyText(doc);
    return {
      id: doc.id,
      clientId: row.client_id,
      name: doc.name,
      startedAt: doc.startedAt,
      lastActivityAt: doc.lastActivityAt,
      done,
      total: total.max,
      totalText: setRangeNumber(total),
      ...(amrap === null ? {} : { amrapText: amrap }),
      loggedBy: row.logged_by,
      workoutId: row.workout_id,
    };
  });
}

/**
 * The "Training now" cards: current clients only, one per client (their latest start), leaving out a workout left
 * open with nothing logged for as long as it takes to finish by itself. Earliest start first.
 */
export function trainingNow(logs: readonly LiveLog[], currentClientIds: ReadonlySet<string>, nowMs: number): LiveLog[] {
  const latest = new Map<string, LiveLog>();
  for (const l of logs) {
    if (!currentClientIds.has(l.clientId)) continue;
    if (nowMs - Date.parse(l.lastActivityAt) >= AUTO_FINISH_IDLE_MS) continue;
    const seen = latest.get(l.clientId);
    if (!seen || Date.parse(l.startedAt) > Date.parse(seen.startedAt)) latest.set(l.clientId, l);
  }
  return [...latest.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

/**
 * Each client's workout in progress (the latest start), from the same logs as "Training now" but without dropping
 * long-idle ones: any log in progress blocks starting another workout for that client.
 */
export function liveLogByClient(logs: readonly LiveLog[]): Map<string, ClientLiveLog> {
  const latest = new Map<string, LiveLog>();
  for (const l of logs) {
    const seen = latest.get(l.clientId);
    if (!seen || Date.parse(l.startedAt) > Date.parse(seen.startedAt)) latest.set(l.clientId, l);
  }
  return new Map([...latest].map(([clientId, l]) => [clientId, { id: l.id, loggedBy: l.loggedBy, workoutId: l.workoutId }]));
}

/** Whole minutes since the start, never negative. */
export const minutesSince = (startedAt: string, nowMs: number): number => Math.max(0, Math.floor((nowMs - Date.parse(startedAt)) / 60_000));
