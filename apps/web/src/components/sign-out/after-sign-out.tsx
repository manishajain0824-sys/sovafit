'use client';

import { useEffect } from 'react';
import { clearDeviceCopies, dropExpiredWork } from '@/lib/device-copies';
import type { EndedSession } from '@/lib/ended-session';

/**
 * On the sign-in page. `ended`: the server ended this coach's session (lib/ended-session.ts), so their copies on this
 * device go. A plain visit only drops what is too old: after a session that ran out, the coach signs in again and gets
 * the unsaved work back.
 */
export function AfterSignOut({ ended }: { ended: EndedSession | null }) {
  const userId = ended?.userId;
  const chosen = ended?.chosen ?? false;
  useEffect(() => {
    if (userId) clearDeviceCopies(userId, { keepUnsentWork: !chosen });
    dropExpiredWork();
  }, [userId, chosen]);
  return null;
}
