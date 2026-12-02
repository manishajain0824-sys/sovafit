'use client';

import { useEffect, useRef } from 'react';
import { awardSession } from '@/app/(coach)/clients/[clientId]/log/[workoutId]/actions';
import { replaceParam } from '@/lib/url-state';

/**
 * Right after the coach finishes a session (?award=1): asks for the client's stickers, PRs and streaks, as the phone
 * does after its own finish, then shows the page again without the flag (with its PR chip). The coach is never held
 * up: the page is already open, and if this fails the catch-up job awards the log within 15 minutes.
 */
export function AwardKickoff({ logId }: { logId: string }) {
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void awardSession(logId)
      .catch(() => undefined)
      // The page reads its data again when the address changes (log-shell.tsx).
      .finally(() => replaceParam('award', '', ''));
  }, [logId]);
  return null;
}
