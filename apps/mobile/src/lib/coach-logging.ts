// Single active logger, phone side (docs/superpowers/specs/2026-11-06-coach-session-logging-design.md).
// Kept apart from the logging screens on purpose: the screens only call useCoachLogging and render
// CoachLoggingBanner (components/log/coach-logging-banner.tsx).
//
// When the coach logs a workout from the website, workout_logs.logged_by is the coach and the server refuses the
// phone's saves for it (loggedByOther). The phone learns it two ways:
//   * instantly, from a save's answer: log-sync adopts the coach's copy and use-active-log sets heldByOther;
//   * from Realtime: the log's row is published (20261106003000_workout_logs_realtime; RLS lets a client hear only
//     their own rows), so a take over, hand back or finish elsewhere arrives at once;
//   * by asking workout_log_logger when the workout opens and when the app comes back to the foreground, and once a
//     minute while the Realtime channel is not connected.
// When the server and the phone disagree (needsServerCopy) the phone takes the server's copy (refreshFromServer),
// so a workout the coach took over, handed back or finished never stays stuck open on the phone.
// While the coach holds it, every coach save (a set ticked, a number typed) changes the row too: the phone then pulls
// the coach's copy (pullCoachCopy, coach-watch.ts) and the read-only pages follow along live. A pull that fails
// (offline) is retried with backoff and on each minute tick; when Realtime (re)connects the phone checks and pulls
// at once, so a dropped connection catches up. Meanwhile `live` is false and the bar says "Reconnecting…".
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js';
import type { LogStatus } from '@caltracker/shared';
import { needsServerCopy, parseLoggerState, type LoggerState } from './active-log-logic';
import { nextServerCopy, parseAskAnswer, retryDelayMs, rowChangeAction, shouldPullCoachCopy, type AskAnswer, type ServerCopy } from './coach-watch';
import { fetchLog } from './log-api';
import { supabase } from './supabase';
import { useActiveLog } from './use-active-log';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How often an open workout asks whether the coach took it over while Realtime is not connected. */
export const CHECK_EVERY_MS = 60_000;

/** Who holds one of the client's logs, or null when unknown (offline, not uploaded yet, not theirs). */
export async function fetchLoggerState(logId: string): Promise<LoggerState | null> {
  if (!UUID.test(logId)) return null;
  const { data, error } = await supabase.rpc('workout_log_logger', { p_log_id: logId });
  if (error) return null;
  return parseLoggerState(data);
}

/** "Continue on my phone": takes the log back from a coach who stopped. False when the server said no. */
export async function reclaimLog(logId: string): Promise<boolean> {
  const { error } = await supabase.rpc('reclaim_workout_log', { p_log_id: logId });
  return !error;
}

/**
 * "Ask to log on my phone": asks the coach (a line in their bell, a banner on their screen) to hand the workout back.
 * The answer carries how long to wait before asking again; null when the server said no.
 */
export async function askHandBack(logId: string): Promise<AskAnswer | null> {
  const { data, error } = await supabase.rpc('request_workout_hand_back', { p_log_id: logId });
  if (error) return null;
  return parseAskAnswer(data);
}

export type CoachLogging = {
  /** The coach logs (or logged) this workout. */
  byCoach: boolean;
  status: LogStatus | null;
  /** The coach stopped (20 min without activity) or left: the client may take it back. */
  canReclaim: boolean;
  lastActivityAt: string | null;
  reclaim: () => Promise<boolean>;
  reclaiming: boolean;
  /** The coach holding it, by first name (null: unknown). */
  coachFirst: string | null;
  /** The client asked the coach to hand it back, and the coach hasn't yet. */
  asked: boolean;
  /** When the client may ask again (ms since the epoch on this phone), 0 when they may now. */
  askAgainAt: number;
  ask: () => Promise<boolean>;
  asking: boolean;
  /**
   * The coach's copy shown is current: Realtime is connected (or still connecting) and the last pull worked. False
   * while catching up after the connection dropped or a pull failed.
   */
  live: boolean;
  /** The first check of who holds it has answered (or failed): until then the screen waits rather than guess. */
  known: boolean;
  /**
   * Bumped on every change of the log's row (each coach save) and each time Realtime (re)connects: the watch from the
   * server's copy (useServerCopy) reads it again then.
   */
  version: number;
};

/**
 * Whether the coach logs this workout. `watch` (an open workout): checks on open, on return to the app and every
 * CHECK_EVERY_MS; otherwise (a finished workout's summary) once. Never throws: without signal the client keeps
 * logging and the server settles it.
 */
export function useCoachLogging(logId: string | undefined, watch = true): CoachLogging {
  const active = useActiveLog();
  const [server, setServer] = useState<LoggerState | null>(null);
  const [reclaiming, setReclaiming] = useState(false);
  const [asked, setAsked] = useState(false);
  const [askAgainAt, setAskAgainAt] = useState(0);
  const [asking, setAsking] = useState(false);
  const [coachName, setCoachName] = useState<string | null>(null);
  const local = active.log && active.log.id === logId ? { status: active.log.status, heldByOther: active.heldByOther } : null;
  const localRef = useRef(local);
  localRef.current = local;
  const { refreshFromServer, pullCoachCopy, adoptReclaimed } = active;
  const [realtime, setRealtime] = useState<'connecting' | 'up' | 'down'>('connecting');
  const [pullFailed, setPullFailed] = useState(false);
  const [known, setKnown] = useState(false);
  const [version, setVersion] = useState(0);
  const failures = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The retry runs the latest check (check and pull refer to each other).
  const checkRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const clearRetry = () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
  };
  /** Pulls the coach's copy; on failure tries again later (backoff), through a check in case it changed hands. */
  const pull = useCallback(async () => {
    const ok = await pullCoachCopy();
    clearRetry();
    if (ok) {
      failures.current = 0;
      setPullFailed(false);
      return;
    }
    failures.current += 1;
    setPullFailed(true);
    retryTimer.current = setTimeout(() => void checkRef.current(), retryDelayMs(failures.current));
  }, [pullCoachCopy]);

  const check = useCallback(
    async (opts: { pull: boolean } = { pull: true }) => {
      if (!logId) return;
      const s = await fetchLoggerState(logId).catch(() => null);
      setKnown(true);
      if (s) {
        // The ask lives on the server (it survives a restart, and clears when the coach hands back).
        setAsked(s.heldByOther && s.status === 'in_progress' && s.handBackAsked);
        if (s.coachFirstName) setCoachName(s.coachFirstName);
        if (s.handBackAsked && s.handBackWaitSeconds > 0) setAskAgainAt(Date.now() + s.handBackWaitSeconds * 1000);
        else if (!s.handBackAsked) setAskAgainAt(0);
      }
      setServer((prev) =>
        prev && s && prev.status === s.status && prev.heldByOther === s.heldByOther && prev.canReclaim === s.canReclaim ? prev : s,
      );
      const wantsPull = shouldPullCoachCopy(s, localRef.current);
      if (s && !wantsPull) {
        // Not held any more (hand back, reclaim, finish): nothing left to catch up on.
        clearRetry();
        failures.current = 0;
        setPullFailed(false);
      }
      if (needsServerCopy(s, localRef.current)) await refreshFromServer().catch(() => undefined);
      else if (opts.pull && wantsPull) await pull();
    },
    [logId, refreshFromServer, pull],
  );
  checkRef.current = () => check();
  const stale = useRef(false);
  stale.current = pullFailed;

  useEffect(() => {
    void check();
    if (!watch || !logId) return;
    let live = false;
    let me: string | null = null;
    setRealtime('connecting');
    void supabase.auth.getSession().then(({ data }) => {
      me = data.session?.user.id ?? null;
    });
    // Every save of the log updates its row; only a change of who logs it, or of its status, needs a check. While
    // the coach holds it, a coach save is pulled at once, and the check then doesn't pull again (rowChangeAction).
    const channel = supabase
      .channel(`coach-logging-${logId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'workout_logs', filter: `id=eq.${logId}` }, (payload) => {
        const row = payload.new as { logged_by?: string | null; status?: string };
        setVersion((v) => v + 1);
        const act = rowChangeAction(row, me, localRef.current?.heldByOther ?? false);
        if (act.pull) void pull();
        if (act.check) void check({ pull: !act.pull });
      })
      .subscribe((status) => {
        const was = live;
        live = status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED;
        if (live) {
          setRealtime('up');
          // Connected, or back after a drop: catch up on anything missed meanwhile.
          if (!was) {
            setVersion((v) => v + 1);
            void check();
          }
        } else if (
          status === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR ||
          status === REALTIME_SUBSCRIBE_STATES.TIMED_OUT ||
          status === REALTIME_SUBSCRIBE_STATES.CLOSED
        ) {
          setRealtime('down');
        }
      });
    const timer = setInterval(() => {
      if (!live || stale.current) void check();
    }, CHECK_EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      clearInterval(timer);
      clearRetry();
      sub.remove();
      void supabase.removeChannel(channel);
    };
  }, [check, watch, logId, pull]);

  const reclaim = useCallback(async () => {
    if (!logId) return false;
    setReclaiming(true);
    try {
      const ok = await reclaimLog(logId);
      // Watched from the server's copy (no copy here): take the log onto the phone first, so the client carries on
      // logging on the same pages instead of "This workout isn't open on this phone any more".
      if (ok && !localRef.current) await adoptReclaimed(logId);
      if (ok) await refreshFromServer();
      await check();
      return ok;
    } finally {
      setReclaiming(false);
    }
  }, [logId, refreshFromServer, check, adoptReclaimed]);

  const ask = useCallback(async () => {
    if (!logId) return false;
    setAsking(true);
    try {
      const answer = await askHandBack(logId);
      if (!answer) {
        // Maybe it changed hands meanwhile (the coach stopped, or handed back): look again.
        await check();
        return false;
      }
      setAsked(true);
      setAskAgainAt(Date.now() + answer.waitMs);
      if (answer.coachFirstName) setCoachName(answer.coachFirstName);
      return true;
    } finally {
      setAsking(false);
    }
  }, [logId, check]);

  // A save's answer (heldByOther) is the instant signal; the server check covers the rest.
  return {
    byCoach: (local?.heldByOther ?? false) || (server?.heldByOther ?? false),
    status: server?.status ?? local?.status ?? null,
    canReclaim: server?.canReclaim ?? false,
    lastActivityAt: server?.lastActivityAt ?? null,
    reclaim,
    reclaiming,
    coachFirst: server?.coachFirstName ?? coachName,
    asked,
    askAgainAt,
    ask,
    asking,
    live: realtime !== 'down' && !pullFailed,
    known,
    version,
  };
}

/**
 * The server's copy of a log the coach logs and this phone has no open copy of (approved LG5 board: started on the
 * coach's iPad). Read when `enabled` turns on and again on each `version` (every row change, from useCoachLogging),
 * one read at a time (a coach typing fast folds into one more read). A failed read is retried with backoff, and the
 * copy shown is marked stale meanwhile. Never sent anywhere: it is only for the read-only pages.
 */
export function useServerCopy(logId: string | undefined, enabled: boolean, version: number): ServerCopy {
  const [copy, setCopy] = useState<ServerCopy>({ kind: 'idle' });
  const want = useRef({ logId, enabled });
  want.current = { logId, enabled };
  const busy = useRef(false);
  const again = useRef(false);
  const mounted = useRef(true);
  const failures = useRef(0);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pullRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const pull = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      do {
        again.current = false;
        const { logId: id, enabled: on } = want.current;
        if (!on || !id || !mounted.current) return;
        const fetched = await fetchLog(id).catch(() => undefined);
        if (!mounted.current) return;
        if (want.current.logId !== id) {
          again.current = true;
          continue;
        }
        setCopy((prev) => nextServerCopy(prev, fetched));
        if (retry.current) clearTimeout(retry.current);
        retry.current = null;
        if (fetched === undefined) {
          failures.current += 1;
          retry.current = setTimeout(() => void pullRef.current(), retryDelayMs(failures.current));
        } else {
          failures.current = 0;
        }
      } while (again.current);
    } finally {
      busy.current = false;
    }
  }, []);
  pullRef.current = pull;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (retry.current) clearTimeout(retry.current);
    };
  }, []);
  useEffect(() => {
    setCopy(enabled && logId ? { kind: 'loading' } : { kind: 'idle' });
    failures.current = 0;
  }, [logId, enabled]);
  useEffect(() => {
    if (enabled && logId) void pull();
  }, [logId, enabled, version, pull]);
  return copy;
}
