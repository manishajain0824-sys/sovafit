import { useFocusEffect } from './use-focus-effect';
import { useCallback, useState } from 'react';
import { loadCoachProfile, type CoachProfile } from './coach-profile';
import { fetchCoachRecord, signAvatar } from './coach-profile-api';
import { useSession } from './session';
import { createSharedRead } from './shared-read';

/** Short, so a goal the coach just changed still shows on the next focus. */
const coachRecordRead = createSharedRead<Awaited<ReturnType<typeof fetchCoachRecord>>>(5000);

/**
 * The client's coach (photo, name, business, bio, join date, goal). Null until known or when there is no coach; works
 * offline. Read again each time the screen using it comes into view, so a goal the coach just changed shows without
 * restarting the app (the photo link is reused, so the image isn't downloaded again).
 */
export function useCoachProfile(): CoachProfile | null {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  // Tagged with the user it belongs to, so a different user never sees the previous user's coach.
  const [state, setState] = useState<{ userId: string; profile: CoachProfile | null } | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let alive = true;
      // Two screens mounted together (Today and the food provider) share one read instead of making two.
      const fetchFresh = () => coachRecordRead.get(`${userId}:${workspaceId}`, () => fetchCoachRecord(workspaceId));
      void loadCoachProfile(userId, { fetchFresh, signUrl: signAvatar }).then((p) => {
        if (alive) setState({ userId, profile: p });
      });
      return () => {
        alive = false;
      };
    }, [userId, workspaceId]),
  );

  return state && state.userId === userId ? state.profile : null;
}
