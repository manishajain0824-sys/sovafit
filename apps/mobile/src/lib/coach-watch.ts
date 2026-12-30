// Watching the coach log (single active logger, phone side): while the coach logs the client's open workout from the
// website, the phone shows the normal logging pages read only, and follows the coach's saves live. Pure rules here;
// coach-logging.ts decides when to pull the coach's copy, use-active-log.tsx stores it, and the logging screen draws it.
import { logSetCount, setProgressText, type LogStatus, type WorkoutLogDoc } from '@caltracker/shared';
import { exerciseLabelOfSet, nextUpLabel } from './log-flow-model';
import type { LoggerState } from './active-log-logic';
import type { StoredLog } from './log-store';

/**
 * What the logging screen shows: `watch` the read-only pages (the coach logs the workout open on this phone),
 * `banner` the full "Your coach is logging / logged this session" card (no open copy here, or it is finished), or
 * `own` the client's own logging. See coachWatchSource for the watch that reads the server's copy.
 */
export function coachWatchView(byCoach: boolean, log: { id: string; status: LogStatus } | null, id: string | undefined): 'watch' | 'banner' | 'own' {
  if (!byCoach) return 'own';
  return log !== null && log.id === id && log.status === 'in_progress' ? 'watch' : 'banner';
}

/** The server's copy of the log the client watches (no copy on this phone): not read yet, read, or the read failed. */
export type ServerCopy =
  | { kind: 'idle' }
  | { kind: 'loading' }
  /** `stale`: the last read failed (offline), so this copy may be behind; the bar says "Reconnecting…". */
  | { kind: 'ok'; log: WorkoutLogDoc | null; stale: boolean }
  | { kind: 'failed' };

/**
 * The server copy after a read: `fetched` is the doc, null (not readable any more) or undefined (the read failed).
 * An older answer landing late never replaces a newer copy, and a failed read keeps what is shown, marked stale. Pure.
 */
export function nextServerCopy(prev: ServerCopy, fetched: WorkoutLogDoc | null | undefined): ServerCopy {
  if (fetched === undefined) return prev.kind === 'ok' ? (prev.stale ? prev : { ...prev, stale: true }) : { kind: 'failed' };
  if (prev.kind === 'ok' && prev.log && fetched && prev.log.id === fetched.id && prev.log.revision > fetched.revision) {
    return prev.stale ? { ...prev, stale: false } : prev;
  }
  return { kind: 'ok', log: fetched, stale: false };
}

/**
 * Where the logging screen's pages come from (approved LG5 board):
 * - `own`: the client logs (nobody else holds it);
 * - `local`: the coach logs the workout open on this phone: its copy, kept up to date by pullCoachCopy;
 * - `server`: the coach logs a workout this phone has no open copy of (started on the coach's iPad): the server's
 *   copy, read again on every change of its row;
 * - `loading`: who holds it isn't known yet, or the server's copy is still on its way;
 * - `banner`: the full card (finished, or the server's copy can't be read, e.g. offline).
 */
export function coachWatchSource(
  coach: { known: boolean; byCoach: boolean; status: LogStatus | null },
  local: { id: string; status: LogStatus } | null,
  server: ServerCopy,
  id: string | undefined,
): 'own' | 'local' | 'server' | 'loading' | 'banner' {
  const hasLocal = local !== null && local.id === id;
  if (!coach.byCoach) return !hasLocal && !coach.known ? 'loading' : 'own';
  if (hasLocal && local.status === 'in_progress') return 'local';
  if (hasLocal || coach.status !== 'in_progress') return 'banner';
  if (server.kind === 'ok') return server.log !== null && server.log.id === id && server.log.status === 'in_progress' ? 'server' : 'banner';
  return server.kind === 'failed' ? 'banner' : 'loading';
}

/**
 * The coach's newest tick, to follow (owner's decision on LG5: the watch jumps to the exercise the coach is on and
 * follows as he logs): the set to jump to when the newest tick changed since `seen`, else null. Pure.
 */
export function followCoach(log: WorkoutLogDoc, seen: string | null): string | null {
  const latest = latestTickedSetId(log);
  return latest !== null && latest !== seen ? latest : null;
}

/** The coach's in-progress log of the client's day, from Today's server logs (logged_by not the client), or null. */
export function coachHeldLog<L extends { status: LogStatus; loggedBy?: string | null }>(logs: readonly L[], me: string | null): L | null {
  if (me === null) return null;
  return logs.find((l) => l.status === 'in_progress' && typeof l.loggedBy === 'string' && l.loggedBy !== me) ?? null;
}

/** A workout_logs row as Realtime sends it (snake_case, the new row of an INSERT or UPDATE). */
export type LogRowChange = { id?: string; logged_by?: string | null; status?: string };

/**
 * What Today does with a Realtime change of one of the client's own logs (one channel for all of them, Today in view):
 * - `card`: the log on the coach card changed (a coach save, a hand back, a finish): the card reads it again and goes
 *   by itself when it ends;
 * - `reload`: who holds a log, or its status, is not what Today shows any more: the coach took it (over again) or
 *   started one on his iPad, or a log finished or was discarded elsewhere; Today reads its logs again;
 * - `none`: nothing Today shows changed (the client's own saves, a coach save of a log Today already shows as his).
 * `shown` is Today's server logs (fetchLogsForDays). Pure.
 */
export function todayLogChange(
  row: LogRowChange,
  shown: readonly { id: string; status: LogStatus; loggedBy?: string | null }[],
  me: string | null,
  coachCardId: string | null,
): 'card' | 'reload' | 'none' {
  if (me === null || typeof row.id !== 'string') return 'none';
  if (row.id === coachCardId) return 'card';
  const coachHolds = (status: string | undefined, by: string | null | undefined) =>
    status === 'in_progress' && typeof by === 'string' && by !== me;
  const known = shown.find((l) => l.id === row.id);
  if (!known) {
    // A log Today has not read: only one the coach made (logging it now, or already finished) changes a card.
    return typeof row.logged_by === 'string' && row.logged_by !== me && row.status !== 'discarded' ? 'reload' : 'none';
  }
  if (known.status !== row.status) return 'reload';
  return coachHolds(known.status, known.loggedBy) !== coachHolds(row.status, row.logged_by) ? 'reload' : 'none';
}

/** Today's card line: "12 of 23 sets · now: Leg Press" (or "next: …" before the coach's first tick). */
export function coachProgressLine(progress: string, now: string | null, started: boolean): string {
  // No progress words for an AMRAP-only workout (no sets): what is next stands alone.
  return now ? [progress, `${started ? 'now' : 'next'}: ${now}`].filter(Boolean).join(' · ') : progress;
}

/** The card's numbers from the coach's copy: "12 of 23 sets · now: Leg Press" and how far along. Pure. */
export function coachCardModel(log: WorkoutLogDoc): { line: string; spoken: string; done: number; total: number } {
  const c = logSetCount(log);
  const progress = c.total.max > 0 ? setProgressText(c.done, c.total) : '';
  const latest = latestTickedSetId(log);
  const now = latest ? exerciseLabelOfSet(log, latest) : nextUpLabel(log);
  return { line: coachProgressLine(progress, now, latest !== null), spoken: progress, done: c.done, total: Math.max(1, c.total.max) };
}

/**
 * Whether Today's coach card should go (Today then reads its logs again and shows the normal card): the log is gone,
 * no longer in progress, or the client holds it again (the coach handed it back, or the client reclaimed it).
 * `row` undefined: the read failed (offline), so nothing changes. Pure.
 */
export function coachCardEnded(row: { loggedBy: string | null; status: LogStatus } | null | undefined, me: string | null): boolean {
  if (row === undefined) return false;
  if (row === null || row.status !== 'in_progress') return true;
  return me !== null && row.loggedBy === me;
}

/**
 * The phone's store after "Continue on my phone" on a workout it had no copy of (watched from the server's copy): the
 * server's log, now the client's again, taken as synced, so the client carries on logging here. Only when the store
 * has nothing else that matters: no log, this same log, or a finished one already uploaded. Otherwise unchanged. Pure.
 */
export function adoptAfterReclaim(stored: StoredLog | null, server: WorkoutLogDoc | null): StoredLog | null {
  if (!server || server.status !== 'in_progress') return stored;
  const free =
    stored === null ||
    stored.log.id === server.id ||
    (stored.log.status !== 'in_progress' && stored.log.revision <= stored.lastSyncedRevision);
  if (!free) return stored;
  if (stored && stored.log.id === server.id && stored.log.revision > server.revision) return stored;
  return { log: server, lastSyncedRevision: server.revision };
}

/** The card's overline: "Luca is logging for you" (or "Your coach is logging for you"). */
export function coachLoggingTitle(coachFirst: string | null): string {
  return `${coachFirst ?? 'Your coach'} is logging for you`;
}

/** "Logged by Luca" on a finished workout the coach logged ("Logged by coach" without a name). */
export function loggedByLabel(coachFirst: string | null): string {
  return `Logged by ${coachFirst ?? 'coach'}`;
}

/** Which controls the logging pages offer. Read only (the coach logs it): moving around and reading only. */
export type LogControls = {
  /** Number boxes take typing. */
  type: boolean;
  tick: boolean;
  markAll: boolean;
  done: boolean;
  addSet: boolean;
  deleteSet: boolean;
  /** "Machine taken? Switch to …" and "Switch" on the coach's substitute. */
  substituteSwitch: boolean;
  /** ⇄: swap the exercise. */
  swap: boolean;
  /** •••: note, drop set, delete, remove. */
  more: boolean;
  /** ✉: a note for the coach. */
  message: boolean;
  addExercise: boolean;
  finish: boolean;
  discard: boolean;
  /** ↺: last time's numbers. */
  history: boolean;
  /** Photos, steps and the demo video. */
  info: boolean;
  /** Swipe, ‹ ›, dots, sections. */
  navigate: boolean;
};

export function logControls(readOnly: boolean): LogControls {
  const edit = !readOnly;
  return {
    type: edit,
    tick: edit,
    markAll: edit,
    done: edit,
    addSet: edit,
    deleteSet: edit,
    substituteSwitch: edit,
    swap: edit,
    more: edit,
    message: edit,
    addExercise: edit,
    finish: edit,
    discard: edit,
    history: true,
    info: true,
    navigate: true,
  };
}

/** The set ticked most recently (latest completedAt; on a tie the later one in the workout), or null. */
export function latestTickedSetId(log: WorkoutLogDoc): string | null {
  let best: { id: string; at: number } | null = null;
  for (const b of log.blocks) {
    for (const e of b.exercises) {
      for (const s of e.sets) {
        if (s.completedAt === null) continue;
        const at = Date.parse(s.completedAt);
        if (Number.isNaN(at)) continue;
        if (best === null || at >= best.at) best = { id: s.id, at };
      }
    }
  }
  return best?.id ?? null;
}

/**
 * Whether a change to the log's row (the coach saved: ticked a set, typed a number) should pull the coach's copy:
 * only while the server and the phone agree the coach holds the open workout. Take over, hand back, reclaim and
 * finish stay with needsServerCopy / refreshFromServer. Pure.
 */
export function shouldPullCoachCopy(server: LoggerState | null, local: { status: LogStatus; heldByOther: boolean } | null): boolean {
  if (!server || !local) return false;
  return server.status === 'in_progress' && server.heldByOther && local.status === 'in_progress' && local.heldByOther;
}

/**
 * The stored log after pulling the coach's copy of the held log: the coach's copy, marked synced so the phone never
 * sends it back, when it is newer and still in progress; otherwise the stored log unchanged (an older answer landing
 * late, a log the coach no longer holds, another log). Pure.
 */
export function adoptCoachCopy(stored: StoredLog | null, server: WorkoutLogDoc, heldId: string | null): StoredLog | null {
  if (!stored || heldId === null || stored.log.id !== heldId || server.id !== heldId) return stored;
  if (server.status !== 'in_progress' || server.revision <= stored.log.revision) return stored;
  return { log: server, lastSyncedRevision: server.revision };
}

/**
 * The client was watching the coach log this workout and the coach just finished it: go straight to the sticker
 * reveal (then the summary), as after the client's own Finish. Pure.
 */
export function revealAfterCoachFinish(watched: boolean, coach: { byCoach: boolean; status: LogStatus | null }): boolean {
  return watched && coach.byCoach && coach.status === 'completed';
}

/** First retry of a failed pull (offline) after this long, doubling each time up to RETRY_MAX_MS. */
export const RETRY_FIRST_MS = 2000;
export const RETRY_MAX_MS = 60_000;

/** How long to wait before the retry after `failures` failed pulls in a row (1 = the first failure). Pure. */
export function retryDelayMs(failures: number): number {
  const n = Math.max(1, Math.floor(failures));
  return Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** Math.min(n - 1, 16));
}

/**
 * What a Realtime change of the log's row asks for. `pull`: a coach save while the coach holds the open workout, so
 * fetch the coach's copy now. `check`: ask who holds it (take over, hand back, finish, the coach going idle). When
 * both, the check must not pull again: one fetch per coach save. Pure.
 */
export function rowChangeAction(
  row: { logged_by?: string | null; status?: string },
  me: string | null,
  localHeld: boolean,
): { pull: boolean; check: boolean } {
  const byOther = row.logged_by !== me;
  const pull = byOther && row.status === 'in_progress' && localHeld;
  return { pull, check: byOther || row.status !== 'in_progress' || localHeld };
}

/** The bar's one line (approved LT2 board): live, or catching up after the connection dropped or a pull failed. */
export function watchLine(live: boolean): string {
  return `Read only while your coach logs · ${live ? 'Live' : 'Reconnecting…'}`;
}

/** The client may ask again this long after asking (the server enforces the same 2 minutes). */
export const ASK_COOLDOWN_MS = 120_000;

/** What request_workout_hand_back answers. */
export type AskAnswer = { asked: boolean; waitMs: number; coachFirstName: string | null };

/** The RPC's JSON, or null when it is not readable. A second ask inside the window still counts as asked. Pure. */
export function parseAskAnswer(data: unknown): AskAnswer | null {
  if (typeof data !== 'object' || data === null) return null;
  const r = data as Record<string, unknown>;
  if (typeof r.requested !== 'boolean') return null;
  const secs = typeof r.waitSeconds === 'number' && r.waitSeconds > 0 ? r.waitSeconds : ASK_COOLDOWN_MS / 1000;
  return {
    asked: true,
    waitMs: Math.round(secs * 1000),
    coachFirstName: typeof r.coachFirstName === 'string' && r.coachFirstName.trim() ? r.coachFirstName.trim() : null,
  };
}

/**
 * The read-only bar's content (the client may ask the coach to hand the workout back):
 * - `reclaim`: the coach stopped (canReclaim): "Take it back" (the bar's existing "Continue on my phone");
 * - `ask`: nothing asked yet: the one line and "Ask to log on my phone";
 * - `asked`: "Asked Luca · waiting…" and a disabled "Ask again" until the 2 minutes pass, then enabled.
 * `coolingMs` is how long until the client may ask again (0 = now). Pure.
 */
export function askBar(input: {
  canReclaim: boolean;
  asked: boolean;
  coolingMs: number;
  coachFirst: string | null;
  live: boolean;
  failed: boolean;
}): { mode: 'reclaim' } | { mode: 'ask' | 'asked'; line: string; button: string; buttonDisabled: boolean } {
  if (input.canReclaim) return { mode: 'reclaim' };
  if (!input.asked) {
    return { mode: 'ask', line: input.failed ? 'Couldn’t ask just now. Try again.' : watchLine(input.live), button: 'Ask to log on my phone', buttonDisabled: false };
  }
  return {
    mode: 'asked',
    line: input.failed ? 'Couldn’t ask just now. Try again.' : `Asked ${input.coachFirst ?? 'your coach'} · waiting…`,
    button: 'Ask again',
    buttonDisabled: input.coolingMs > 0,
  };
}
