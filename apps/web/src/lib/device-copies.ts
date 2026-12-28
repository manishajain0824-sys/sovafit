import { DRAFT_MAX_AGE_MS, DRAFT_PREFIX, decodeDraft } from './session-draft';
import { MESSAGE_DRAFT_PREFIX } from './message-draft';
import { PAGE_DRAFT_PREFIX } from './page-draft';
import { WORKOUT_DRAFT_PREFIX, decodeWorkoutDraft, workoutDraftExpired } from './workout-draft';

// What the coach website keeps on a device that holds client data, and the one clean-up for every way of signing out:
//
//   where            what                                          kept for
//   localStorage     a live session's sets not on the server yet   2 days   (session-draft.ts)
//   localStorage     a planned workout's unsaved changes           30 days  (workout-draft.ts)
//   sessionStorage   unsent messages                               the tab  (message-draft.ts)
//   sessionStorage   unsaved changes on a page                     24 hours (page-draft.ts)
//
// Signing out by choice clears all four, and says so first when one of the first two is there (components/sign-out).
// A session the server ended (signed out everywhere from another browser, a sign-in method taken off) clears the last
// two; the first two stay, two days at most, because nobody was asked. A session that only ran out clears nothing.
// Only the copies of the coach who is signed out are ever counted or cleared: a shared computer may hold another's.

export type Unsent = 'none' | 'some' | 'maybe';

type Stored = { key: string; raw: string };

function stored(s: Storage): Stored[] {
  const out: Stored[] = [];
  for (let i = 0; i < s.length; i++) {
    const key = s.key(i);
    const raw = key === null ? null : s.getItem(key);
    if (key !== null && raw !== null) out.push({ key, raw });
  }
  return out;
}

const isLiveSession = (c: Stored, userId: string) => c.key.startsWith(DRAFT_PREFIX) && decodeDraft(c.raw)?.userId === userId;
const isWorkoutChanges = (c: Stored, userId: string) => c.key.startsWith(`${WORKOUT_DRAFT_PREFIX}${userId}:`);

/** Whether this coach has workout work on this device that isn't on the server. `maybe`: the device wouldn't say. */
export function unsentWork(userId: string, now = Date.now()): Unsent {
  try {
    const found = stored(window.localStorage).some((c) => {
      const live = c.key.startsWith(DRAFT_PREFIX) ? decodeDraft(c.raw) : null;
      // As mergeDrafts: a copy the server has already caught up with, or of a session that ended, brings nothing back.
      if (live) return live.userId === userId && now - live.savedAt <= DRAFT_MAX_AGE_MS && live.doc.status === 'in_progress' && live.doc.revision > live.base.revision;
      if (!isWorkoutChanges(c, userId)) return false;
      const d = decodeWorkoutDraft(c.raw);
      return d !== null && !workoutDraftExpired(d, now);
    });
    return found ? 'some' : 'none';
  } catch {
    return 'maybe';
  }
}

/** Each copy on its own: one the browser won't remove must not keep the others. */
function removeWhere(area: () => Storage, gone: (c: Stored) => boolean): void {
  try {
    const s = area();
    for (const c of stored(s).filter(gone)) {
      try {
        s.removeItem(c.key);
      } catch {
        // The next one.
      }
    }
  } catch {
    // Storage blocked: nothing was kept there either.
  }
}

/**
 * This coach signs out. `keepUnsentWork`: they weren't told about unsent workout work, so it stays, for two days at most
 * after it was typed. Never throws: signing out goes on whatever the browser does.
 */
export function clearDeviceCopies(userId: string, { keepUnsentWork = false }: { keepUnsentWork?: boolean } = {}): void {
  removeWhere(
    () => window.sessionStorage,
    ({ key }) => key.startsWith(`${MESSAGE_DRAFT_PREFIX}${userId}:`) || key.startsWith(`${PAGE_DRAFT_PREFIX}${userId}:`),
  );
  if (!keepUnsentWork) {
    removeWhere(
      () => window.localStorage,
      (c) => isLiveSession(c, userId) || isWorkoutChanges(c, userId),
    );
    return;
  }
  try {
    const s = window.localStorage;
    for (const c of stored(s)) {
      const d = isWorkoutChanges(c, userId) ? decodeWorkoutDraft(c.raw) : null;
      if (d) s.setItem(c.key, JSON.stringify({ ...d, signedOut: true }));
    }
  } catch {
    // They keep their usual 30 days.
  }
}

/** The copies nobody may use any more, whoever's they are: on the sign-in page, where no coach is signed in to do it. */
export function dropExpiredWork(now = Date.now()): void {
  removeWhere(
    () => window.localStorage,
    (c) => {
      if (c.key.startsWith(DRAFT_PREFIX)) {
        const d = decodeDraft(c.raw);
        return d !== null && now - d.savedAt > DRAFT_MAX_AGE_MS;
      }
      if (!c.key.startsWith(WORKOUT_DRAFT_PREFIX)) return false;
      const d = decodeWorkoutDraft(c.raw);
      return d !== null && workoutDraftExpired(d, now);
    },
  );
}
