'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fingerprint } from './page-draft';
import { useDraftOwner } from './use-page-draft';
import {
  offerableDraft,
  readWorkoutDraft,
  removeWorkoutDraft,
  staleWorkoutDraftKeys,
  workoutDraftKey,
  writeWorkoutDraft,
  WORKOUT_DRAFT_DEBOUNCE_MS,
  WORKOUT_DRAFT_PREFIX,
} from './workout-draft';

export type WorkoutDraftOffer<T> = { doc: T; savedAt: number; changedSince: boolean };

/**
 * Keeps a workout's unsaved edits in localStorage (see workout-draft.ts) and offers them back when the editor opens
 * with a draft that differs from the saved copy. While an offer is open nothing is written, so it is never
 * overwritten before the coach chooses. A save (dirty turns false) removes the draft. Changes the page already put back
 * itself (`restored`) are not offered a second time.
 */
export function useWorkoutDraft<T>({
  workoutId,
  savedJson,
  dirty,
  doc,
  parse,
  restored = null,
  enabled = true,
}: {
  workoutId: string;
  /** The saved copy, as JSON (what `doc` is compared with). */
  savedJson: string;
  dirty: boolean;
  doc: T;
  parse: (raw: unknown) => T | null;
  /** What a reload already put back on the page (usePageDraft's `kept`). A stored copy with other changes is still offered. */
  restored?: T | null;
  enabled?: boolean;
}) {
  const userId = useDraftOwner();
  const key = enabled && userId ? workoutDraftKey(userId, workoutId) : null;
  const [offer, setOffer] = useState<WorkoutDraftOffer<T> | null>(null);
  const ready = useRef(false);
  // Set the moment a draft is offered (state would be a render late) until the coach chooses: the stored copy stays.
  const holding = useRef(false);
  const first = useRef({ savedJson, parse });
  const base = fingerprint(savedJson);

  // On open: offer a draft that differs from the saved copy, or drop it.
  useEffect(() => {
    if (!key || !userId) return;
    try {
      const stored: { key: string; raw: string }[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        const raw = k?.startsWith(WORKOUT_DRAFT_PREFIX) ? window.localStorage.getItem(k) : null;
        if (k && raw !== null) stored.push({ key: k, raw });
      }
      for (const k of staleWorkoutDraftKeys(stored, { userId, now: Date.now() })) removeWorkoutDraft(k);
    } catch {
      // Storage blocked: nothing to tidy.
    }
    const raw = readWorkoutDraft(key);
    if (raw !== null) {
      const o = offerableDraft(raw, { userId, savedJson: first.current.savedJson, base, now: Date.now() });
      const parsed = o ? first.current.parse(o.doc) : null;
      if (o && parsed) {
        holding.current = true;
        setOffer({ doc: parsed, savedAt: o.savedAt, changedSince: o.changedSince });
      } else removeWorkoutDraft(key);
    }
    ready.current = true;
    return () => {
      ready.current = false;
    };
    // Only the first mount of a key decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, userId]);

  // The page has put the same changes back after a reload: nothing to choose, so the next edit is kept again.
  const same = useMemo(() => offer !== null && restored !== null && JSON.stringify(offer.doc) === JSON.stringify(restored), [offer, restored]);
  const shown = same ? null : offer;
  useEffect(() => {
    if (same) holding.current = false;
  }, [same]);

  // Whether the coach has edited since a reload put the changes back. Until then the stored copy is already right, and
  // writing it again could replace what another window has stored in the meantime.
  const edited = useRef(false);

  // While unsaved: keep the latest copy a moment after the last edit. Saved: remove it.
  const paused = shown !== null;
  useEffect(() => {
    if (!key || !userId || !ready.current || paused || holding.current) return;
    if (!dirty) {
      // The copy is gone, so typing the same changes again must store them again.
      edited.current = true;
      removeWorkoutDraft(key);
      return;
    }
    if (same && !edited.current) {
      if (JSON.stringify(doc) === JSON.stringify(restored)) return;
      edited.current = true;
    }
    const timer = setTimeout(() => writeWorkoutDraft(key, { userId, savedAt: Date.now(), base, doc }), WORKOUT_DRAFT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [key, userId, base, doc, dirty, paused, same, restored]);

  const close = useCallback(() => setOffer(null), []);
  /** Puts the offered copy back (it is then unsaved, so it is kept again). */
  const restore = useCallback(
    (put: (d: T) => void) => {
      holding.current = false;
      if (offer) put(offer.doc);
      setOffer(null);
    },
    [offer],
  );
  /** Throws the offered copy away. */
  const discard = useCallback(() => {
    holding.current = false;
    if (key) removeWorkoutDraft(key);
    setOffer(null);
  }, [key]);
  /**
   * A save went through as workout `id`: its stored copy goes too. Usually that is this key, but a new workout's
   * reload (a deploy) mounts with a fresh id while the restored doc, and so the save, keeps the first load's id, whose
   * copy would otherwise be offered on the saved workout's page.
   */
  const saved = useCallback(
    (id: string) => {
      if (enabled && userId) removeWorkoutDraft(workoutDraftKey(userId, id));
    },
    [enabled, userId],
  );
  return { offer: shown, restore, discard, close, saved };
}
