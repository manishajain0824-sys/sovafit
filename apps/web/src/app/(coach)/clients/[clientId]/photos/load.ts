import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { isMissingTableError } from '@/lib/missing-table';
import { groupCheckIns, type CheckIn } from './check-ins';

/** Whether the client turned progress photos on, and their check-in days (ids and dates only: no paths, no links). */
export type ProgressPhotosData = { consented: boolean; checkIns: CheckIn[] };

/**
 * Reads go through RLS: only this workspace's coach sees the consent row and the photo rows (a paused or past client's
 * too); any other coach gets nothing back, which reads as "not turned on". Links are made on the server when the coach
 * picks two days (progressPhotoLinks). If the tables aren't in the database yet (web deployed first), that reads as "not turned on".
 */
export async function loadProgressPhotos(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string): Promise<ProgressPhotosData> {
  const consent = await supabase.from('progress_photo_consents').select('client_id').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle();
  if (isMissingTableError(consent.error)) return { consented: false, checkIns: [] };
  if (consent.error) throw new Error(`Could not load photo consent: ${consent.error.message}`);
  if (!consent.data) return { consented: false, checkIns: [] };
  const photos = await supabase
    .from('progress_photos')
    .select('id, angle, taken_on')
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .order('taken_on')
    .limit(100);
  if (isMissingTableError(photos.error)) return { consented: false, checkIns: [] };
  if (photos.error) throw new Error(`Could not load progress photos: ${photos.error.message}`);
  return { consented: true, checkIns: groupCheckIns(photos.data.map((p) => ({ id: p.id, angle: p.angle, takenOn: p.taken_on }))) };
}
