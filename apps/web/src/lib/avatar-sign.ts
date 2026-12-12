import type { SupabaseClient } from '@supabase/supabase-js';
import { thumbPathOf, type Database } from '@caltracker/shared';
import { withVersion } from './avatar-version';

// No server-only imports: the client page's shell (app/(coach-shell)/client-shell) signs in the browser, with the coach's
// own token (the bucket's policy decides), as the server pages do.

/** How long a signed photo link works. Pages are loaded fresh, so a short life is enough. */
const SIGNED_URL_SECONDS = 60 * 60;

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
