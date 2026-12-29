'use client';

import { useEffect } from 'react';
import { clearDeviceCopies, dropExpiredWork } from '@/lib/device-copies';
import type { EndedSession } from '@/lib/ended-session';

const DONE = 'sovafit:ended-session-done';

/** Whether this page already cleared for that sign-out: Back or a reload within the cookie's minute must not do it again. */
function done(mark: string): boolean {
  try {
    return window.localStorage.getItem(DONE) === mark;
  } catch {
    return false;
  }
}
function setDone(mark: string): void {
  try {
    window.localStorage.setItem(DONE, mark);
  } catch {
    // Storage blocked: there is nothing to clear a second time either.
  }
}

/**
 * On the sign-in page. `ended`: the server ended this coach's session (lib/ended-session.ts), so their copies on this
 * device go, once per sign-out. A plain visit only drops what is too old: after a session that ran out, the coach signs in again and gets
 * the unsaved work back.
 */
export function AfterSignOut({ ended }: { ended: EndedSession | null }) {
  const userId = ended?.userId;
  const chosen = ended?.chosen ?? false;
  const mark = ended?.mark;
  useEffect(() => {
    if (userId && mark && !done(mark)) {
      clearDeviceCopies(userId, { keepUnsentWork: !chosen });
      setDone(mark);
    }
    dropExpiredWork();
  }, [userId, chosen, mark]);
  return null;
}
