'use server';

import { revalidatePath } from 'next/cache';
import { FEEDBACK_KEYS, cleanWording, validateWording, type Database, type FeedbackWording } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// N3 PR5: save a client's edited hint / praise lines (migration 20261214100000). The workspace is always requireCoach()'s.
// The shared banned-word check runs here and again in the database; an empty object clears every edit.

type LinesJson = Database['public']['Functions']['save_nutrition_wording']['Args']['p_lines'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaveWordingOutcome = { ok: true } | ActionFailure;

export async function saveWording(input: { clientId: string; lines: FeedbackWording }): Promise<SaveWordingOutcome> {
  const { workspaceId } = await requireCoach();
  const where = 'action:nutrition.saveWording';
  if (typeof input !== 'object' || input === null || typeof input.clientId !== 'string' || !UUID.test(input.clientId)) return fail('wording_invalid', where);
  const lines = cleanWording(input.lines);
  const bad = validateWording(lines);
  const first = FEEDBACK_KEYS.find((k) => bad[k]);
  if (first) return fail(bad[first]?.issue === 'banned' ? 'wording_banned' : 'wording_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('save_nutrition_wording', { p_workspace_id: workspaceId, p_client_id: input.clientId, p_lines: lines as unknown as LinesJson });
  if (error) {
    const code =
      error.hint === 'banned_word' ? 'wording_banned'
      : error.hint === 'no_base_goal' ? 'wording_no_goal'
      : error.code === '42501' ? 'targets_client_removed'
      : error.code === '22023' ? 'wording_invalid'
      : 'wording_save_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/clients/[clientId]/nutrition', 'page');
  return { ok: true };
}
