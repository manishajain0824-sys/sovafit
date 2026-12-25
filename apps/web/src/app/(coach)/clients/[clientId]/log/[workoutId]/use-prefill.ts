import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkoutDoc, WorkoutLogDoc } from '@caltracker/shared';
import { loadPrefill } from './actions';
import { idsToAsk, mergePrefill, type Prefill } from './prefill-model';

/**
 * Last time and Auto progression for every exercise of the session, those swapped in since the page opened too (so the new
 * exercise pre-fills with its own last numbers). They are only a hint: a failed fetch is asked again at the next change.
 */
export function usePrefill({ clientId, workoutId, opened, log, page: { lastTimes, progression } }: {
  clientId: string;
  workoutId: string;
  /** The session (or the plan, before it starts) as the page loaded it: `page` holds its exercises. */
  opened: Pick<WorkoutLogDoc, 'blocks'> | Pick<WorkoutDoc, 'blocks'>;
  log: WorkoutLogDoc | null;
  page: Prefill;
}): Prefill {
  const [fetched, setFetched] = useState<Prefill>({ lastTimes: {}, progression: {} });
  const asked = useRef<Set<string> | null>(null);
  useEffect(() => {
    const known = (asked.current ??= new Set(idsToAsk(opened, new Set())));
    const ids = idsToAsk(log, known);
    if (ids.length === 0) return;
    for (const id of ids) known.add(id);
    loadPrefill({ clientId, workoutId, exerciseIds: ids })
      .then((more) => setFetched((was) => mergePrefill(more, was)))
      .catch(() => ids.forEach((id) => known.delete(id)));
  }, [clientId, workoutId, opened, log]);
  return useMemo(() => mergePrefill({ lastTimes, progression }, fetched), [lastTimes, progression, fetched]);
}
