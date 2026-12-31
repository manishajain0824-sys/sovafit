import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { sendWorkoutLevel, syncTimeZone } from './awards';
import { currentWorkspace, joinConfirmedCoach, pendingInvite, removedFrom, type ClaimedWorkspace, type JoinAnswer, type JoinTarget } from './claim';
import { coachAccountOf, type CoachAccount } from './coach-account';
import { claimedAfterFailure, claimedFromSaved, forgetsSavedClaim, sessionAfterLoad, type Claimed } from './claim-state';
import { cacheClaim, parseStoredSession, readCachedClaim } from './launch-cache';
import { readStoredSessionRaw, supabase } from './supabase';
import { reportError } from './error-reporting';
import { isNetworkFailure } from './network-failure';
import { applyAuthEvent, onResetReleased, reReadSession } from './reset-hold';

type SessionState = {
  /**
   * True until the stored session has been read, and (when signed in) the coach link is known: the copy saved on the
   * phone at the last check (build 18, so the app draws at once), else the first check's answer.
   */
  loading: boolean;
  session: Session | null;
  workspace: ClaimedWorkspace | null;
  /** Set when there is no coach because one removed this client: that coach's business name. */
  removedFromWorkspace: string | null;
  /** Set when there is no coach because this is a coach's own account (owner or staff, no client role). */
  coachAccount: CoachAccount | null;
  /** Set when there is no coach yet but one has invited this email: the app asks "Join <business>?" first. */
  pendingInvite: ClaimedWorkspace | null;
  claimError: string | null;
  /** "Check again": re-reads the coach link and any waiting invite. Read only: it never joins a coach. */
  recheck: () => Promise<void>;
  /** Joins the coach the client said yes to, and no other (joinConfirmedCoach). Only on a tap on "Join <business>". Never throws. */
  join: (target: JoinTarget) => Promise<JoinAnswer>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [claimed, setClaimed] = useState<Claimed | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  useEffect(() => {
    let settled = false;
    const storedRead = readStoredSessionRaw().then(parseStoredSession, () => null);
    void supabase.auth.getSession().then(async ({ data, error }) => {
      settled = true;
      // Offline with an expired token: keep the saved session rather than flashing sign-in (sessionAfterLoad).
      const next = data.session ?? sessionAfterLoad({ session: null, error }, error ? await storedRead : null);
      setSession(next);
      setSessionReady(true);
    });
    // Launch speed (build 18): getSession() waits for supabase-js to refresh an expired token (a network round trip
    // on most opens). The session saved on the phone is enough to draw the app meanwhile: every request still waits
    // for the refreshed token inside supabase-js, and a session the server refuses signs out as before.
    void storedRead.then((stored) => {
        if (settled || !stored) return;
        setSession((s) => s ?? stored);
        setSessionReady(true);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      settled = true;
      // A password-reset screen is saving (the emailed link signs the phone in first): it shows its own result, and the
      // session is re-read when it lets go (reset-hold.ts).
      applyAuthEvent(next, setSession);
    });
    const off = onResetReleased(() => reReadSession(() => supabase.auth.getSession(), setSession));
    return () => {
      data.subscription.unsubscribe();
      off();
    };
  }, []);

  const userId = session?.user.id ?? null;

  // Checks can overlap (sign-in, "Check again", returning to the app): only the latest one's answer is applied.
  const latest = useRef(0);

  /**
   * With a target: join that coach (only when the client tapped Join), and answer how it went. Without: only read the
   * current link and any waiting invite. Opening the app, signing in and "Check again" are all read only, so no coach
   * is ever linked without the client agreeing (security review 2026-11-28, L3).
   */
  const runCheck = useCallback(async (id: string, target?: JoinTarget): Promise<JoinAnswer | null> => {
    const mode = target ? 'claim' : 'read';
    const ticket = ++latest.current;
    try {
      const joined = target ? await joinConfirmedCoach(target) : null;
      // Not joined: they may have a coach already, so the current link is read rather than assumed gone.
      const workspace = joined?.ok ? joined.workspace : await currentWorkspace();
      const [removed, coachAccount, pending] = workspace
        ? [null, null, null]
        : await Promise.all([removedFrom(), coachAccountOf(id), pendingInvite()]);
      if (ticket !== latest.current) return joined;
      setClaimError(null);
      setClaimed({ userId: id, workspace, removedFrom: removed, coachAccount, pendingInvite: coachAccount ? null : pending });
      // The next launch draws the app from this answer at once (and none when there is no coach).
      void cacheClaim(id, workspace);
      return joined;
    } catch (e) {
      const forget = forgetsSavedClaim(mode, e);
      if (!isNetworkFailure(e)) reportError('auth', e, { step: `claim_${mode}` });
      // Only for now (no signal, an outage): the saved link is read here too, because an offline check can fail
      // before the launch's own read of it has finished, and it must still keep the client in.
      const saved = forget ? null : await readCachedClaim(id);
      const failed = target ? { ok: false as const, reason: isNetworkFailure(e) ? ('offline' as const) : ('server' as const) } : null;
      if (ticket !== latest.current) return failed;
      setClaimError('Could not check your invite. Try again.');
      // Transient failures never disconnect a client who was connected; a definitive refusal of the read-only check
      // moves them out and forgets the saved link (claimedAfterFailure).
      setClaimed((prev) => claimedAfterFailure(prev, id, mode, e, saved).claimed);
      if (forget) void cacheClaim(id, null);
      return failed;
    }
  }, []);

  // Runs once per signed-in user (also after a deep-link sign-in). Read only.
  useEffect(() => {
    if (userId) {
      // Launch speed (build 18): the coach link as last checked on this phone, so the app draws at once instead of
      // waiting for the check below. The check's answer replaces it (a removed client is moved out as before).
      const id = userId;
      void readCachedClaim(id).then((cached) => setClaimed((prev) => claimedFromSaved(prev, id, cached)));
      void runCheck(userId);
      // The server counts weeks in the client's own time zone: keep the profile's equal to the phone's.
      void syncTimeZone(userId);
      void sendWorkoutLevel(userId);
    } else setClaimed(null);
  }, [userId, runCheck]);

  const recheck = useCallback(async () => {
    if (userId) await runCheck(userId);
  }, [userId, runCheck]);

  const join = useCallback(
    async (target: JoinTarget): Promise<JoinAnswer> => (userId ? await runCheck(userId, target) : null) ?? { ok: false, reason: 'server' },
    [userId, runCheck],
  );

  // Re-read the coach link (and the phone's time zone) whenever the app comes back to the foreground, so a client
  // the coach removed sees it without signing out. Read only: it never joins a coach. Access itself is enforced by the database either way.
  useEffect(() => {
    if (!userId) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void runCheck(userId);
        // The phone may have travelled to another time zone while it was in the background.
        void syncTimeZone(userId);
        void sendWorkoutLevel(userId);
      }
    });
    return () => sub.remove();
  }, [userId, runCheck]);

  const value = useMemo<SessionState>(
    () => ({
      loading: !sessionReady || (userId !== null && claimed?.userId !== userId),
      session,
      workspace: claimed?.userId === userId ? claimed.workspace : null,
      removedFromWorkspace: claimed?.userId === userId ? claimed.removedFrom : null,
      coachAccount: claimed?.userId === userId ? claimed.coachAccount : null,
      pendingInvite: claimed?.userId === userId ? claimed.pendingInvite : null,
      claimError,
      recheck,
      join,
    }),
    [sessionReady, session, userId, claimed, claimError, recheck, join],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
