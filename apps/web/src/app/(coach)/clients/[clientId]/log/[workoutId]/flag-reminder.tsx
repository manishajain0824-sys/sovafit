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
  const [stored, setStored] = useState(() => {
    try {
      return window.localStorage.getItem(storeKey);
    } catch {
      return null;
    }
  });
  if (muscles === null) return null;
  const lines = exercises.flatMap((e) =>
    sessionReminders({ name: e.exerciseName, primaryMuscles: muscles[e.exerciseId] ?? [] }, flags, e.exerciseId in muscles).map((r) => ({
      key: `${e.id}:${r.flag.id}`,
      text:
        r.kind === 'same_area'
          ? `${e.exerciseName} works the same area as the open ${flagHeadline(r.flag)}. Check it with ${clientFirstName}.`
          : `${e.exerciseName}: not checked against the open ${flagHeadline(r.flag)}.`,
    })),
  );
  if (lines.length === 0) return null;
  const small = stored === minimisedValue(flags);
  const toggle = () => {
    const next = small ? 'open' : minimisedValue(flags);
    setStored(next);
    try {
      window.localStorage.setItem(storeKey, next);
    } catch {
      // No storage: kept until the page changes.
    }
  };
  return <ReminderView lines={lines} small={small} onToggle={toggle} />;
}

/** What "minimised" is stored as: it names the flags it hid, so a new or changed set of flags opens the reminder. */
export const minimisedValue = (flags: readonly Pick<ClientFlag, 'id'>[]): string =>
  `min:${flags.map((f) => f.id).sort().join(',')}`;

/** Names the client and their injury, so nothing here may be marked data-ph-safe (session replay). */
export function ReminderView({ lines, small, onToggle }: { lines: readonly { key: string; text: string }[]; small: boolean; onToggle: () => void }) {
  return (
    <aside className={styles.notice} aria-label="Flag reminder" data-testid="flag-reminder">
      <button type="button" className={styles.textButton} aria-expanded={!small} onClick={onToggle}>
        {small ? `Flag reminder (${lines.length}): show` : 'Hide reminder'}
      </button>
      {small ? null : lines.map((l) => <p key={l.key}>{l.text}</p>)}
    </aside>
  );
}
