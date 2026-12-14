'use server';

import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { isMissingTableError } from '@/lib/missing-table';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// Progress photos are read-only for the coach: this is the only action, and it only makes links. The files are in the
// private progress-photos bucket; storage RLS lets only the client's coach read them. Links last two minutes and are
// made when the coach picks two days, never stored, logged or sent to analytics (only codes leave through fail()).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK_FOR_S = 120;
const MAX_IDS = 6;
const BUCKET = 'progress-photos';

/** Short-lived links to photos of one client, by photo id (the paths are read from the database, never taken from the page). */
export async function progressPhotoLinks(clientId: string, ids: string[]): Promise<{ ok: true; urls: Record<string, string> } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:progressPhotos.links';
  if (typeof clientId !== 'string' || !UUID.test(clientId) || !Array.isArray(ids) || ids.length === 0 || ids.length > MAX_IDS || !ids.every((i) => typeof i === 'string' && UUID.test(i))) {
    return fail('request_invalid', where);
  }
  const supabase = await createServerSupabase();
  const rows = await supabase.from('progress_photos').select('id, photo_path').eq('workspace_id', workspaceId).eq('client_id', clientId).in('id', ids);
  if (isMissingTableError(rows.error)) return fail('progress_photo_gone', where);
  if (rows.error) return failFor(rows.error, 'progress_photo_open_failed', where);
  if (rows.data.length === 0) return fail('progress_photo_gone', where);
  const signed = await supabase.storage.from(BUCKET).createSignedUrls(
    rows.data.map((r) => r.photo_path),
    LINK_FOR_S,
  );
  if (signed.error) return failFor(signed.error, 'progress_photo_open_failed', where);
  const idOfPath = new Map(rows.data.map((r) => [r.photo_path, r.id]));
  const urls: Record<string, string> = {};
  for (const s of signed.data) {
    const id = s.path ? idOfPath.get(s.path) : undefined;
    if (id && s.signedUrl) urls[id] = s.signedUrl;
  }
  return { ok: true, urls };
}
