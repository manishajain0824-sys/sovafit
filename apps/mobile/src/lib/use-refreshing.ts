import { useCallback, useEffect, useRef, useState } from 'react';
import { trackRefresh } from './refresh-state';

/** Pull to refresh with the real refreshing state: { refreshing, onRefresh } for a RefreshControl (audit D4). */
export function useRefreshing(run: (() => Promise<unknown>) | undefined) {
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const onRefresh = useCallback(() => {
    void trackRefresh(run, (on) => {
      if (alive.current) setRefreshing(on);
    });
  }, [run]);
  return { refreshing, onRefresh };
}
