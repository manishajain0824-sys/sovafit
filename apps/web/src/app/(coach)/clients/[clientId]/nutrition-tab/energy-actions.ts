'use server';

import { revalidatePath } from 'next/cache';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { validFactor } from '@/lib/energy';
import { createServerSupabase } from '@/lib/supabase/server';

// Energy loop E4: the one write on the Energy card, the coach's base activity factor. It only calls the existing
// save_client_energy_settings RPC (migration 20261218500000), which re-checks the range, the coach and paused clients.
// null puts the default back.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type SaveFactorOutcome = { ok: true } | ActionFailure;

export async function saveBaseFactor(clientId: string, factor: number | null): Promise<SaveFactorOutcome> {
  const { workspaceId } = await requireCoach();
  const where = 'action:nutrition.saveBaseFactor';
  const valid = typeof clientId === 'string' && UUID.test(clientId) && (factor === null || validFactor(factor));
  if (!valid) return fail('energy_factor_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('save_client_energy_settings', {
    p_workspace_id: workspaceId,
    p_client_id: clientId,
    p_base_factor: factor === null ? (null as unknown as number) : Math.round(factor * 100) / 100,
  });
  if (error) {
    const code = error.hint === 'bad_factor' ? 'energy_factor_invalid' : error.code === '42501' ? 'targets_client_removed' : 'energy_factor_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/clients/[clientId]/nutrition', 'page');
  return { ok: true };
}
