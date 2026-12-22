'use server';

import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// Marks the client's food notes as opened by a coach (existing mark_food_notes_seen RPC: re-checks the coach, the
// two-step lock and that the person is still a client). Best effort: a failure changes nothing on screen, and nothing
// about the notes is logged.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function markFoodNotesSeen(clientId: string, updatedAt?: string | null): Promise<{ ok: boolean }> {
  const { workspaceId } = await requireCoach();
  if (typeof clientId !== 'string' || !UUID.test(clientId)) return { ok: false };
  const supabase = await createServerSupabase();
  // p_updated_at = the notes version the coach actually saw: an edit the client saves later stays unseen.
  const { error } = await supabase.rpc('mark_food_notes_seen', { p_workspace_id: workspaceId, p_client_id: clientId, ...(updatedAt ? { p_updated_at: updatedAt } : {}) });
  return { ok: !error };
}
