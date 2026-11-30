'use server';

import { revalidatePath } from 'next/cache';
import { fail, failFor, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Keeps exactly these clients active; every other client is paused (choose_active_clients checks the coach, the limit,
 * open invites and the 30-day wait). The workspace is always the signed-in coach's, never the browser's.
 */
export async function chooseActiveClients(ids: string[]): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every((id) => typeof id === 'string' && UUID.test(id))) {
    return fail('request_invalid', 'action:billing.chooseActiveClients');
  }
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('choose_active_clients', { p_ws: workspaceId, p_active: ids });
  if (error) return failFor(error, 'choose_active_failed', 'action:billing.chooseActiveClients');
  revalidatePath('/', 'layout');
  return { ok: true };
}
