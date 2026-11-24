// The phone's exercise-detail cache wired to the server. Reads go through RLS as the signed-in client:
// built-in exercises and their own workspace's custom ones, and their own workspace's pinned demo links.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'react-native';
import { EXERCISE_OVERRIDE_PHOTO_BUCKET, ownExerciseImages, overridePictures } from '@caltracker/shared';
import { demoUrl } from './demo-link';
import { createDetailCache, type DetailCache, type ExerciseDetail } from './exercise-detail';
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

// ---------- The coach's own pictures (private bucket, signed links) ----------

/** Signed links last an hour; one is reused until 5 minutes before it runs out. */
const SIGNED_URL_SECONDS = 60 * 60;
const SIGNED_REUSE_MS = (SIGNED_URL_SECONDS - 5 * 60) * 1000;
const signed = new Map<string, { url: string; at: number }>();
let pending: { paths: Set<string>; done: Promise<void> } | null = null;

/** Links already signed and still good, by path (for the first paint). */
export function knownCoachPictureUrls(paths: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of paths) {
    const s = signed.get(p);
    if (s && Date.now() - s.at < SIGNED_REUSE_MS) out[p] = s.url;
  }
  return out;
}

/**
 * Signed links for coach pictures, by path. Paths asked for in the same moment (every thumbnail on a screen) go in one
 * request. A path that can't be signed (offline, file gone, no longer this workspace's client) is left out, and the
 * screen shows our illustration. Never throws.
 */
export async function signCoachPictures(paths: readonly string[]): Promise<Record<string, string>> {
  const missing = paths.filter((p) => !(p in knownCoachPictureUrls([p])));
  if (missing.length > 0) {
    if (!pending) {
      const batch = { paths: new Set<string>(), done: Promise.resolve() };
      batch.done = new Promise<void>((resolve) => setTimeout(resolve, 0)).then(async () => {
        pending = null;
        try {
          const { data } = await supabase.storage.from(EXERCISE_OVERRIDE_PHOTO_BUCKET).createSignedUrls([...batch.paths], SIGNED_URL_SECONDS);
          const at = Date.now();
          for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) signed.set(d.path, { url: d.signedUrl, at });
        } catch {
          // illustrations instead
        }
      });
      pending = batch;
    }
    for (const p of missing) pending.paths.add(p);
    await pending.done;
  }
  return knownCoachPictureUrls(paths);
}

/** Signs and starts downloading the coach's pictures of these exercises, so they are on the phone in the gym. Never throws. */
export function prefetchCoachPictures(details: readonly ExerciseDetail[]): void {
  const paths = details.flatMap((d) => (d.coachPictures ?? []).flatMap((p) => [p.path, p.thumbPath]));
  if (paths.length === 0) return;
  void signCoachPictures(paths).then((urls) => {
    for (const u of Object.values(urls)) Image.prefetch(u).catch(() => undefined);
  });
}

/** Forget every signed link (sign-out). */
export function forgetCoachPictureLinks(): void {
  signed.clear();
}

async function fetchRemote(ids: string[]): Promise<ExerciseDetail[]> {
  const [own, pinned] = await Promise.all([
    supabase
      .from('exercises')
      .select('id, name, image_paths, primary_muscles, secondary_muscles, equipment, instructions, youtube_url')
      .in('id', ids),
    // '*': the pinned link plus, from 20261124000100, the coach's own pictures (an older server just has no picture columns).
    supabase.from('exercise_overrides').select('*').in('exercise_id', ids),
  ]);
  if (own.error) {
    console.warn(`[exercises] details: ${own.error.message}`);
    throw new Error('Could not load exercise details');
  }
  // A missing pinned link only means falling back to the exercise's own link, so it never fails the load.
  const pins = new Map((pinned.data ?? []).map((o) => [o.exercise_id, o.youtube_url]));
  const pictures = new Map((pinned.data ?? []).map((o) => [o.exercise_id, overridePictures(o)]));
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
    coachPictures: pictures.get(e.id) ?? [],
  }));
}

let current: { userId: string; cache: DetailCache } | null = null;

/**
 * The exercise-detail cache of this signed-in user. A different user (sign out, sign in as someone else) gets a
 * new, empty one, the same way the log store is made per user, so nothing carries over in memory either.
 */
export function exerciseDetailsFor(userId: string): DetailCache {
  if (current?.userId !== userId) {
    forgetCoachPictureLinks(); // another person's links never carry over
    current = { userId, cache: createDetailCache(AsyncStorage, fetchRemote, userId) };
  }
  return current.cache;
}
