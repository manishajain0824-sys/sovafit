import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useRef, useState } from 'react';
import { readSeenAtWithBaseline } from './recipe-seen';
import { fetchShareTimes } from './recipes-api';
import { newShareCount } from './recipes-logic';
import { useSession } from './session';

/**
 * How many recipes my coach shared since I last opened Recipes: the bell's dot and its "Your coach shared N new recipes."
 * line (no push; the bell reads recipe_shares.created_at). 0 while loading, offline or when nothing is new.
 */
export function useNewRecipeCount(): number {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const [count, setCount] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!userId || !workspaceId) return;
      void Promise.all([fetchShareTimes(userId, workspaceId), readSeenAtWithBaseline(userId, workspaceId)]).then(
        ([times, seen]) => alive.current && setCount(newShareCount(times, seen)),
        () => undefined,
      );
    }, [userId, workspaceId]),
  );
  return count;
}
