'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { HEARTBEAT_MS, heartbeat, runGate, type GateCoach, type GateResult, type VouchAnswer } from './gate';
import { COACH_CHANGED } from './refresh-coach';

/** Asks the Worker's /api/vouch (src/worker/vouch.ts) to apply the sign-in rule and vouch for this session. */
export async function askVouch(): Promise<VouchAnswer> {
  const res = await fetch('/api/vouch', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
  let body: VouchAnswer['body'] = null;
  try {
    body = (await res.json()) as VouchAnswer['body'];
  } catch {
    // Not JSON (an outage page): the status decides.
  }
  return { status: res.status, body };
}

const here = () => `${window.location.pathname}${window.location.search}`;

const BOUNCE_KEY = 'ct-coach-gate-security-bounce';
const BOUNCE_MS = 60_000;

/**
 * Leaves the page for `to` with a full load: the next page is server-rendered (sign-in, /security …). False when it
 * would be a second trip to /security within a minute: /security passed the session and sent it back, yet /api/vouch
 * still refuses it (the two disagree, say over a duplicated cookie). Then the page shows "Try again" instead of looping.
 */
function leave(to: string): boolean {
  if (to.startsWith('/security')) {
    try {
      const last = Number(window.sessionStorage.getItem(BOUNCE_KEY) ?? 0);
      if (Date.now() - last < BOUNCE_MS) return false;
      window.sessionStorage.setItem(BOUNCE_KEY, String(Date.now()));
    } catch {
      // No storage (private mode): no guard, as before.
    }
  }
  window.location.replace(to);
  return true;
}

function clearBounce() {
  try {
    window.sessionStorage.removeItem(BOUNCE_KEY);
  } catch {
    // nothing to clear
  }
}

export type CoachGateState = { kind: 'checking' } | { kind: 'error'; retry: () => void } | { kind: 'ready'; coach: GateCoach };

/**
 * The browser's coach gate (gate.ts) for the shell pages: 'checking' first, then the coach, or it leaves for sign-in,
 * /not-a-coach or /security. While the page stays open, a heartbeat keeps the session's vouch from running out (every
 * 5 minutes and whenever the tab comes back into view), and sends the coach away the moment the rule fails (signed
 * out elsewhere, "Sign out everywhere", the trusted-device cookie ran out).
 */
export function useCoachGate(): CoachGateState {
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [result, setResult] = useState<GateResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setResult(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void runGate(supabase, askVouch, here()).then((r) => {
      if (!active) return;
      if (r.kind === 'redirect') {
        if (!leave(r.to)) setResult({ kind: 'error' });
        return;
      }
      if (r.kind === 'ready') clearBounce();
      setResult(r);
    });
    return () => {
      active = false;
    };
  }, [supabase, attempt]);

  // The coach's own units changed (Sova's card): read the coach again, with the page left as it is meanwhile. A failed
  // read keeps what is on screen; the next load has the new ones.
  const ready = result?.kind === 'ready';
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const onChanged = (e: Event) => {
      e.preventDefault();
      void runGate(supabase, askVouch, here())
        .then((r) => active && r.kind === 'ready' && setResult(r))
        .catch(() => {});
    };
    window.addEventListener(COACH_CHANGED, onChanged);
    return () => {
      active = false;
      window.removeEventListener(COACH_CHANGED, onChanged);
    };
  }, [supabase, ready]);

  const sessionId = result?.kind === 'ready' ? result.coach.sessionId : null;
  useEffect(() => {
    if (!sessionId) return;
    let busy = false;
    const beat = () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      void heartbeat(supabase, sessionId, askVouch, here()).then((r) => {
        busy = false;
        if (r.kind === 'redirect') leave(r.to);
      });
    };
    const timer = setInterval(beat, HEARTBEAT_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') beat();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [supabase, sessionId]);

  if (!result) return { kind: 'checking' };
  if (result.kind === 'ready') return { kind: 'ready', coach: result.coach };
  return { kind: 'error', retry };
}

const CoachContext = createContext<GateCoach | null>(null);
export const CoachProvider = CoachContext.Provider;

/** The signed-in coach on a shell page (only rendered once the gate let them through). */
export function useCoach(): GateCoach {
  const coach = useContext(CoachContext);
  if (!coach) throw new Error('useCoach: outside the coach shell layout');
  return coach;
}
