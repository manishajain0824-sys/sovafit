// The year recap for the signed-in client, in January only: the copy on the phone at once, then a fresh read.
// 'none' = no workout in the year (no offer, no card); 'error' = no copy and no signal (never zeros as facts).
import { useCallback, useEffect, useState } from 'react';
import { localToday, recapYearOn, type YearRecap } from '@caltracker/shared';
import { useSession } from './session';
import { createSharedRead } from './shared-read';
import { fetchRecap, readCachedRecap, readGoal, saveGoal } from './year-recap-api';

export type YearRecapState =
  | { status: 'off' }
  | { status: 'loading'; year: number }
  | { status: 'none'; year: number }
  | { status: 'error'; year: number }
  | { status: 'ready'; year: number; recap: YearRecap };

// Every screen that shows the recap (offer, Progress card, the story) shares one read per 10 minutes.
const recapRead = createSharedRead<YearRecap | null>(10 * 60_000);

export function useYearRecap(): YearRecapState & { retry: () => void } {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const year = recapYearOn(localToday());
  const [state, setState] = useState<YearRecapState>({ status: 'off' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (year === null || !userId || !workspaceId) {
      setState({ status: 'off' });
      return;
    }
    let alive = true;
    let shown = false;
    setState({ status: 'loading', year });
    void readCachedRecap(userId, workspaceId, year).then((cached) => {
      if (alive && cached && !shown) {
        shown = true;
        setState({ status: 'ready', year, recap: cached });
      }
    });
    recapRead
      .get(`${userId}.${workspaceId}.${year}.${attempt}`, () => fetchRecap(userId, workspaceId, year))
      .then((recap) => {
        if (!alive) return;
        shown = true;
        setState(recap ? { status: 'ready', year, recap } : { status: 'none', year });
      })
      .catch(async () => {
        if (!alive) return;
        const cached = await readCachedRecap(userId, workspaceId, year);
        if (alive) setState(cached ? { status: 'ready', year, recap: cached } : { status: 'error', year });
      });
    return () => {
      alive = false;
    };
  }, [year, userId, workspaceId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
}

// Saving the goal on the story tells Progress (still mounted under it) at once.
const goalListeners = new Set<() => void>();

/** The client's goal for `year` (saved on this phone only), and a way to set it. */
export function useRecapGoal(year: number | null) {
  const userId = useSession().session?.user.id ?? null;
  const [goal, setGoal] = useState<number | null>(null);
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const on = () => setChanged((n) => n + 1);
    goalListeners.add(on);
    return () => {
      goalListeners.delete(on);
    };
  }, []);
  useEffect(() => {
    if (!userId || year === null) return;
    let alive = true;
    void readGoal(userId, year).then((g) => {
      if (alive) setGoal(g?.workouts ?? null);
    });
    return () => {
      alive = false;
    };
  }, [userId, year, changed]);
  const save = useCallback(
    async (workouts: number) => {
      if (!userId || year === null) return;
      await saveGoal(userId, year, workouts);
      setGoal(workouts);
      for (const on of goalListeners) on();
    },
    [userId, year],
  );
  return { goal, save };
}
