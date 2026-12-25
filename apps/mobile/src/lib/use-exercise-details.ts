import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { startRenewal } from './coach-pictures-renew';
import type { CoachPictureUrls } from './coach-pictures';
import type { ExerciseDetail } from './exercise-detail';
import { coachPicturesFor, exerciseDetailsFor, prefetchExerciseImages } from './exercise-detail-api';
import { useSession } from './session';

/**
 * Details for these exercises, loaded once per set of ids. Starts from whatever the signed-in user's cache already
 * holds in memory, so a second visit paints at once, and fills in as the load finishes. A failed load leaves what
 * is known. Signed out, it is empty.
 */
export function useExerciseDetails(ids: readonly string[]): Record<string, ExerciseDetail> {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const key = useMemo(() => [...new Set(ids)].sort().join(','), [ids]);
  const known = (): Record<string, ExerciseDetail> => {
    const out: Record<string, ExerciseDetail> = {};
    if (!userId || !key) return out;
    const cache = exerciseDetailsFor(userId);
    for (const id of key.split(',')) {
      const d = cache.peek(id);
      if (d) out[id] = d;
    }
    return out;
  };
  const [details, setDetails] = useState(known);
  useEffect(() => {
    if (!userId || !key) return;
    let alive = true;
    // Reset first: another user's details must not linger for a moment.
    setDetails(known());
    exerciseDetailsFor(userId)
      .load(key.split(','))
      .then((found) => {
        if (!alive) return;
        for (const d of Object.values(found)) prefetchExerciseImages(d.imagePaths);
        setDetails((prev) => ({ ...prev, ...found }));
      })
      .catch(() => undefined); // photos are a nicety: the name alone is fine
    return () => {
      alive = false;
    };
  }, [userId, key]);
  const coach = useCoachPictures(userId, workspaceId, key ? key.split(',') : []);
  // Same object when nothing changed, so a re-render does not repaint the pictures.
  return useMemo(() => {
    const ids = Object.keys(coach);
    if (ids.length === 0) return details;
    const out = { ...details };
    for (const id of ids) if (out[id]) out[id] = { ...out[id], coachPictures: coach[id] };
    return out;
  }, [details, coach]);
}

const NONE: Record<string, CoachPictureUrls[]> = {};

/**
 * The coach's pictures of these exercises in the client's workspace (null ids: all of that workspace's), signed.
 * Starts from what is already signed in memory, loads in the background, renews the links before they expire while the
 * screen is open (and on return to the foreground), and keeps the last answer if a load fails. Empty (library
 * pictures) while loading, signed out, or without a workspace. `thumbsOnly`: for long lists, signs only thumbnails.
 */
export function useCoachPictures(
  userId: string | null,
  workspaceId: string | null,
  ids: readonly string[] | null,
  thumbsOnly = false,
): Record<string, CoachPictureUrls[]> {
  const key = ids === null ? '*' : [...new Set(ids)].sort().join(',');
  const [found, setFound] = useState<{ scope: string; pictures: Record<string, CoachPictureUrls[]> }>({ scope: '', pictures: NONE });
  const scope = `${userId}/${workspaceId}/${key}`;
  useEffect(() => {
    if (!userId || !workspaceId || !key) return;
    const pictures = coachPicturesFor(userId, workspaceId);
    const wanted = key === '*' ? null : key.split(',');
    const seen = pictures.peek(wanted);
    setFound({ scope, pictures: Object.keys(seen).length > 0 ? seen : NONE });
    return startRenewal({
      pictures,
      ids: wanted,
      thumbsOnly,
      onResult: (next) => setFound({ scope, pictures: Object.keys(next).length > 0 ? next : NONE }),
      isActive: () => AppState.currentState === 'active',
      onForeground: (cb) => {
        const sub = AppState.addEventListener('change', (state) => {
          if (state === 'active') cb();
        });
        return () => sub.remove();
      },
    });
  }, [scope, userId, workspaceId, key, thumbsOnly]);
  return found.scope === scope ? found.pictures : NONE; // another user's or workspace's pictures never linger
}
