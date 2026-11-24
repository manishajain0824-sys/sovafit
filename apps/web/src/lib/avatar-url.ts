import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { thumbPathOf, type Database } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { withVersion } from './avatar-version';

/** How long a signed photo link works. Pages are rendered fresh, so a short life is enough. */
const SIGNED_URL_SECONDS = 60 * 60;

/**
 * A short-lived link to the signed-in coach's photo thumbnail, or null when they have none (initials show instead).
 * The bucket is private, so the browser can only load the photo through a link signed here on the server.
 * `?v=` changes with the profile's updated_at, so a replaced photo is never served from the browser cache.
 * Wrapped in cache() so the sidebar and the page sign once per request.
 */
export const coachAvatarUrl = cache(async (): Promise<string | null> => {
  const coach = await requireCoach();
  if (!coach.avatarPath) return null;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.storage.from('avatars').createSignedUrl(thumbPathOf(coach.avatarPath), SIGNED_URL_SECONDS);
  if (error || !data) return null; // a missing file just means initials
  return withVersion(data.signedUrl, coach.profileUpdatedAt);
});

/**
 * Signed thumbnail links for other people's photos (clients set their own in the app, build 13), by person id, in one
 * request. People without a photo, or whose photo the coach may not see (the bucket's policy decides), are left out.
 */
export async function signAvatarThumbs(
  supabase: SupabaseClient<Database>,
  people: readonly { id: string; avatarPath?: string | null; avatarUpdatedAt?: string | null }[],
): Promise<Record<string, string>> {
  const withPhoto = people.filter((p): p is typeof p & { avatarPath: string } => Boolean(p.avatarPath));
  if (withPhoto.length === 0) return {};
  const { data, error } = await supabase.storage.from('avatars').createSignedUrls(withPhoto.map((p) => thumbPathOf(p.avatarPath)), SIGNED_URL_SECONDS);
  if (error || !data) return {}; // initials instead
  const byPath = new Map(data.flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl] as const] : [])));
  const out: Record<string, string> = {};
  for (const p of withPhoto) {
    const link = byPath.get(thumbPathOf(p.avatarPath));
    if (link) out[p.id] = withVersion(link, p.avatarUpdatedAt);
  }
  return out;
}
