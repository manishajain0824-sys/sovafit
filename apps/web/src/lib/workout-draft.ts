// A copy of a workout's unsaved edits in this browser (localStorage), per coach and workout id, so a save that keeps
// failing (or a closed tab, a crashed browser) never costs the work. Unlike the page draft (page-draft.ts: this tab,
// reloads only), it survives closing the tab and works inside the program's day sheet. It is written a moment after
// the last edit, offered back on reopen ("Restore unsaved changes" / "Discard"), and removed after a good save or when
// the coach signs out (device-copies.ts).

export const WORKOUT_DRAFT_PREFIX = 'sovafit:workout-draft:';
export const WORKOUT_DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** Counted from a sign-out the coach wasn't asked about, not from the typing: work that was there gets two days. */
export const WORKOUT_DRAFT_SIGNED_OUT_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;
export const WORKOUT_DRAFT_DEBOUNCE_MS = 800;

export type WorkoutDraft = { userId: string; savedAt: number; base: string; doc: unknown; signedOutAt?: number };

export const workoutDraftExpired = (d: WorkoutDraft, now: number) =>
  now - d.savedAt > WORKOUT_DRAFT_MAX_AGE_MS || (d.signedOutAt !== undefined && now - d.signedOutAt > WORKOUT_DRAFT_SIGNED_OUT_MAX_AGE_MS);

export const workoutDraftKey = (userId: string, workoutId: string) => `${WORKOUT_DRAFT_PREFIX}${userId}:${workoutId}`;

export function decodeWorkoutDraft(raw: string | null): WorkoutDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof WorkoutDraft, unknown>> | null;
    if (!v || typeof v.userId !== 'string' || typeof v.savedAt !== 'number' || typeof v.base !== 'string' || !v.doc || typeof v.doc !== 'object') return null;
    return { userId: v.userId, savedAt: v.savedAt, base: v.base, doc: v.doc, ...(typeof v.signedOutAt === 'number' ? { signedOutAt: v.signedOutAt } : {}) };
  } catch {
    return null;
  }
}

/**
 * The draft to offer, or null. It must be this coach's, recent, and different from the saved copy (`savedJson`).
 * `base` is the fingerprint of the saved copy the edits grew from: when it no longer matches, the workout was saved
 * elsewhere since, and the offer says so (`changedSince`).
 */
export function offerableDraft(
  raw: string | null,
  o: { userId: string; savedJson: string; base: string; now: number },
): { doc: unknown; savedAt: number; changedSince: boolean } | null {
  const d = decodeWorkoutDraft(raw);
  if (!d || d.userId !== o.userId || workoutDraftExpired(d, o.now) || d.savedAt > o.now + 60_000) return null;
  if (JSON.stringify(d.doc) === o.savedJson) return null;
  return { doc: d.doc, savedAt: d.savedAt, changedSince: d.base !== o.base };
}

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readWorkoutDraft(key: string): string | null {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeWorkoutDraft(key: string, d: WorkoutDraft): void {
  try {
    store()?.setItem(key, JSON.stringify(d));
  } catch {
    // Storage full or blocked: the workout still saves as before.
  }
}

export function removeWorkoutDraft(key: string): void {
  try {
    store()?.removeItem(key);
  } catch {
    // Nothing to do.
  }
}

/** Drafts that are broken, too old or another coach's, to remove at startup. */
export function staleWorkoutDraftKeys(stored: readonly { key: string; raw: string }[], o: { userId: string; now: number }): string[] {
  return stored
    .filter((s) => s.key.startsWith(WORKOUT_DRAFT_PREFIX))
    .filter((s) => {
      const d = decodeWorkoutDraft(s.raw);
      return !d || d.userId !== o.userId || workoutDraftExpired(d, o.now);
    })
    .map((s) => s.key);
}
