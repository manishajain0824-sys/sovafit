'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SavedPlan } from '@caltracker/shared';
import { useCoach } from '@/lib/coach-gate/use-coach';
import { loadSavedPlan } from '@/lib/coaching-plans/data';
import { createBrowserSupabase } from '@/lib/supabase/client';

export type SavedPlanState = { kind: 'loading' } | { kind: 'ready'; plan: SavedPlan | null };

/** The workspace's saved presentation, read in the browser; `reload` reads it again (after "Start from sample"). A failed read reaches the error boundary. */
export function useSavedPlan() {
  const coach = useCoach();
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [state, setState] = useState<SavedPlanState>({ kind: 'loading' });
  const [failed, setFailed] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    loadSavedPlan(supabase, coach.workspaceId).then(
      (plan) => active && setState({ kind: 'ready', plan }),
      (e: unknown) => active && setFailed(e instanceof Error ? e : new Error(String(e))),
    );
    return () => {
      active = false;
    };
  }, [supabase, coach.workspaceId, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  if (failed) throw failed;
  return { state, reload, supabase, coach };
}
