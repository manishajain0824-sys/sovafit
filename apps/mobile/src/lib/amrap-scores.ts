// The offline AMRAP score list (AMRAP plan, section 6): every finished AMRAP of the signed-in client (key, log, date,
// rounds), so "Last time" and "Best" show with no signal. Kept per account under caltracker.amrapScores.<user id>
// (sign-out removes every caltracker. key: sign-out.ts). Read under RLS through log_blocks_amrap_client_idx and
// refreshed with the week's plan (week-warm-run.ts); a score saved on this phone is added at once, before the upload.
// The rules (which AMRAPs are "the same", the score of a log) are @caltracker/shared's (amrapScoresOf, amrapKey).
import { LOG_TREE_SELECT, amrapScoresOf, logRowToDoc, type AmrapScore, type LogTreeRow, type WorkoutLogDoc } from '@caltracker/shared';
import type { KeyValueStorage } from './log-store';

/** The most scores kept (newest first by date). */
export const AMRAP_SCORES_KEPT = 500;
/** Logs read per refresh: the newest with an AMRAP. */
export const AMRAP_LOGS_READ = 100;
/** A score added here and not yet in the server's list is kept this long (its upload may still be waiting). */
export const LOCAL_SCORE_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

export const amrapScoresKey = (userId: string) => `caltracker.amrapScores.${userId}`;

const isScore = (v: unknown): v is AmrapScore => {
  const s = v as Partial<AmrapScore> | null;
  return (
    typeof s === 'object' &&
    s !== null &&
    typeof s.key === 'string' &&
    typeof s.logId === 'string' &&
    typeof s.at === 'string' &&
    !Number.isNaN(Date.parse(s.at)) &&
    typeof s.rounds === 'number' &&
    Number.isInteger(s.rounds) &&
    s.rounds >= 0
  );
};

/** The stored list; unreadable entries are dropped, an unreadable value is none. Pure. */
export function parseAmrapScores(raw: string | null): AmrapScore[] {
  if (raw === null) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter(isScore) : [];
  } catch {
    return [];
  }
}

const newestFirst = (a: AmrapScore, b: AmrapScore) => Date.parse(b.at) - Date.parse(a.at);
const sameScore = (a: AmrapScore, b: AmrapScore) => a.logId === b.logId && a.key === b.key;

/** `list` with `added` in (a log's scores replace its earlier ones), newest first, at most AMRAP_SCORES_KEPT. Pure. */
export function withScores(list: readonly AmrapScore[], added: readonly AmrapScore[]): AmrapScore[] {
  const logs = new Set(added.map((s) => s.logId));
  return [...list.filter((s) => !logs.has(s.logId)), ...added].sort(newestFirst).slice(0, AMRAP_SCORES_KEPT);
}

/**
 * The list after a server read: the server's scores, plus those added here that it does not have yet (their upload
 * may still be waiting) when under LOCAL_SCORE_KEPT_MS old. Pure.
 */
export function afterServerRead(server: readonly AmrapScore[], local: readonly AmrapScore[], nowMs: number): AmrapScore[] {
  const there = new Set(server.map((s) => s.logId));
  const waiting = local.filter((s) => !there.has(s.logId) && nowMs - Date.parse(s.at) < LOCAL_SCORE_KEPT_MS && !server.some((x) => sameScore(x, s)));
  return withScores(server, waiting);
}

export type AmrapScoreDeps = {
  storage: KeyValueStorage;
  /** The completed logs of this client that have an AMRAP, newest first (RLS keeps it to this client's own rows). */
  fetchLogs: (userId: string) => Promise<WorkoutLogDoc[]>;
  now: () => number;
};

export type AmrapScoreList = {
  load(userId: string): Promise<AmrapScore[]>;
  /** A log finished here: its scores are in the list at once. */
  add(userId: string, log: WorkoutLogDoc): Promise<AmrapScore[]>;
  /** Reads the server's list; on any failure the list stays as it is (never throws). */
  refresh(userId: string): Promise<AmrapScore[]>;
};

export function createAmrapScoreList(deps: AmrapScoreDeps): AmrapScoreList {
  // One change at a time, so an add during a refresh is never lost.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(op: () => Promise<T>): Promise<T> => {
    const next = queue.then(op, op);
    queue = next.catch(() => undefined);
    return next;
  };
  const load = async (userId: string) => parseAmrapScores(await deps.storage.getItem(amrapScoresKey(userId)));
  const write = async (userId: string, list: AmrapScore[]) => {
    await deps.storage.setItem(amrapScoresKey(userId), JSON.stringify(list));
    return list;
  };
  return {
    load: (userId) => serial(() => load(userId)),
    add: (userId, log) =>
      serial(async () => {
        const scores = amrapScoresOf(log);
        const list = await load(userId);
        return scores.length === 0 ? list : write(userId, withScores(list, scores));
      }),
    refresh: async (userId) => {
      const logs = await deps.fetchLogs(userId).catch(() => null);
      return serial(async () => {
        const list = await load(userId);
        if (!logs) return list;
        return write(userId, afterServerRead(logs.flatMap(amrapScoresOf), list, deps.now()));
      });
    },
  };
}

/** The real server read: the log ids through the AMRAP index, then those logs, finished ones only. */
export async function fetchAmrapLogs(userId: string): Promise<WorkoutLogDoc[]> {
  const { supabase } = await import('./supabase');
  const ids = await supabase
    .from('log_blocks')
    .select('log_id, created_at')
    .eq('client_id', userId)
    .not('amrap_seconds', 'is', null)
    .order('created_at', { ascending: false })
    .limit(AMRAP_LOGS_READ);
  if (ids.error) throw new Error(`amrap scores: ${ids.error.message}`);
  const logIds = [...new Set(ids.data.map((r) => r.log_id))];
  if (logIds.length === 0) return [];
  const logs = await supabase.from('workout_logs').select(LOG_TREE_SELECT).in('id', logIds).eq('status', 'completed');
  if (logs.error) throw new Error(`amrap scores: ${logs.error.message}`);
  // Built by concatenation, so supabase-js cannot infer the shape; LogTreeRow describes it.
  return (logs.data as unknown as LogTreeRow[]).map(logRowToDoc);
}
