// The phone's exercise-detail cache wired to the server. Reads go through RLS as the signed-in client:
// built-in exercises and their own workspace's custom ones, and their own workspace's pinned demo links.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'react-native';
import { EXERCISE_OVERRIDE_PHOTO_BUCKET, OVERRIDE_PICTURE_COLUMNS, ownExerciseImages } from '@caltracker/shared';
import { COACH_PICTURE_LINK_SECONDS, createCoachPictures, type CoachPictures } from './coach-pictures';
import { demoUrl } from './demo-link';
import { createDetailCache, type DetailCache, type ExerciseDetail } from './exercise-detail';
import { isSignedInAs } from './me';
import { supabase } from './supabase';

const BUCKET = 'exercise-images';

/** Public URL of an exercise photo (same bucket the coach dashboard shows). Pure: no network call. */
export function exerciseImageUrl(path: string): string {
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Starts downloading photos so they are on the phone when the thumbnail or sheet shows. Never throws. */
export function prefetchExerciseImages(paths: readonly string[]): void {
  for (const p of paths) Image.prefetch(exerciseImageUrl(p)).catch(() => undefined);
}

async function fetchRemote(ids: string[]): Promise<ExerciseDetail[]> {
  const [own, pinned] = await Promise.all([
    supabase
      .from('exercises')
      .select('id, name, image_paths, primary_muscles, secondary_muscles, equipment, instructions, youtube_url')
      .in('id', ids),
    supabase.from('exercise_overrides').select('exercise_id, youtube_url').in('exercise_id', ids),
  ]);
  if (own.error) {
    console.warn(`[exercises] details: ${own.error.message}`);
    throw new Error('Could not load exercise details');
  }
  // A missing pinned link only means falling back to the exercise's own link, so it never fails the load.
  const pins = new Map((pinned.data ?? []).map((o) => [o.exercise_id, o.youtube_url]));
  return own.data.map((e) => ({
    id: e.id,
    name: e.name,
    imagePaths: ownExerciseImages(e.image_paths),
    primaryMuscles: e.primary_muscles,
    secondaryMuscles: e.secondary_muscles,
    equipment: e.equipment,
    instructions: e.instructions,
    // A stored link that isn't a YouTube video is skipped, so the coach's bad pin can't hide a good link.
    videoUrl: demoUrl(pins.get(e.id)) ?? demoUrl(e.youtube_url),
  }));
}

let current: { userId: string; cache: DetailCache } | null = null;

/**
 * The exercise-detail cache of this signed-in user. A different user (sign out, sign in as someone else) gets a
 * new, empty one, the same way the log store is made per user, so nothing carries over in memory either.
 */
export function exerciseDetailsFor(userId: string): DetailCache {
  if (current?.userId !== userId) current = { userId, cache: createDetailCache(AsyncStorage, fetchRemote, userId) };
  return current.cache;
}

let currentPictures: { key: string; pictures: CoachPictures } | null = null;

/**
 * The coach's own exercise pictures for this user in this workspace (a client of two coaches gets each one's own).
 * Reads go through RLS as the client; the private bucket is shown through signed links made in one request.
 */
export function coachPicturesFor(userId: string, workspaceId: string): CoachPictures {
  const key = `${userId}/${workspaceId}`;
  if (currentPictures?.key !== key) {
    currentPictures = {
      key,
      pictures: createCoachPictures({
        storage: AsyncStorage,
        userId,
        workspaceId,
        isSignedInAs,
        async fetchRows(ids) {
          let q = supabase
            .from('exercise_overrides')
            .select(`exercise_id, ${OVERRIDE_PICTURE_COLUMNS}` as const)
            .eq('workspace_id', workspaceId)
            .not('start_photo_path', 'is', null);
          if (ids) q = q.in('exercise_id', [...ids]);
          const { data, error } = await q;
          if (error || !data) throw new Error('Could not read coach pictures'); // no message: it could name a path
          return data;
        },
        async signPaths(paths) {
          const { data, error } = await supabase.storage.from(EXERCISE_OVERRIDE_PHOTO_BUCKET).createSignedUrls(paths, COACH_PICTURE_LINK_SECONDS);
          if (error || !data) return new Map();
          return new Map(data.flatMap((d) => (d.path && d.signedUrl && !d.error ? [[d.path, d.signedUrl] as const] : [])));
        },
      }),
    };
  }
  return currentPictures.pictures;
}
