'use client';

import { useEffect, useState } from 'react';
import { flagHeadline, sessionReminders, type ClientFlag, type LogExerciseDoc } from '@caltracker/shared';
import { createBrowserSupabase } from '@/lib/supabase/client';
import styles from './session.module.css';

type Muscles = Record<string, string[]>;

/** Primary muscles by exercise id; an id that could not be read stays missing (its exercise is "not checked"). */
function useMuscles(ids: string[], on: boolean): Muscles | null {
  const [muscles, setMuscles] = useState<Muscles | null>(null);
  const key = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    if (!on || !key) return;
    let live = true;
    void (async () => {
      const { data } = await createBrowserSupabase().from('exercises').select('id, primary_muscles').in('id', key.split(','));
      if (live) setMuscles(Object.fromEntries((data ?? []).map((e) => [e.id, e.primary_muscles])));
    })();
    return () => {
      live = false;
    };
  }, [key, on]);
  return muscles;
}

/**
 * Coach only, on the in-person session screen: a reminder when an exercise on this page works the same area as an open
 * pain or injury flag. Minimised state is kept for the session (the log) on this device.
 */
export function FlagReminder({
  logId,
  exercises,
  flags,
  clientFirstName,
}: {
  logId: string;
  exercises: readonly LogExerciseDoc[];
  flags: readonly ClientFlag[];
  clientFirstName: string;
}) {
  const muscles = useMuscles(exercises.map((e) => e.exerciseId), flags.length > 0);
  const storeKey = `ct-flag-reminder:${logId}`;
  // Nothing renders until the muscles load (client only), so reading storage here cannot mismatch the server.
  const [small, setSmall] = useState(() => {
    try {
      return window.localStorage.getItem(storeKey) === 'min';
    } catch {
      return false;
    }
  });
  if (muscles === null) return null;
  const lines = exercises.flatMap((e) =>
    sessionReminders({ name: e.exerciseName, primaryMuscles: muscles[e.exerciseId] ?? [] }, flags, e.exerciseId in muscles).map((r) => ({
      key: `${e.id}:${flagHeadline(r.flag)}`,
      text:
        r.kind === 'same_area'
          ? `${e.exerciseName} works the same area as the open ${flagHeadline(r.flag)}. Check it with ${clientFirstName}.`
          : `${e.exerciseName}: not checked against the open ${flagHeadline(r.flag)}.`,
    })),
  );
  if (lines.length === 0) return null;
  const toggle = () => {
    setSmall(!small);
    try {
      window.localStorage.setItem(storeKey, small ? 'open' : 'min');
    } catch {
      // No storage: kept until the page changes.
    }
  };
  return (
    <aside className={styles.notice} aria-label="Flag reminder" data-testid="flag-reminder">
      <button type="button" className={styles.textButton} aria-expanded={!small} onClick={toggle}>
        {small ? `Flag reminder (${lines.length}): show` : 'Hide reminder'}
      </button>
      {small
        ? null
        : lines.map((l) => (
            <p key={l.key} data-ph-safe="">
              {l.text}
            </p>
          ))}
    </aside>
  );
}
