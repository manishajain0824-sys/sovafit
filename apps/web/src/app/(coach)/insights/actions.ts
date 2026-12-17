'use server';

import { revalidatePath } from 'next/cache';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { draftMessageIssue, isInsightAction, insightRuleOf, cleanRuleParams, type InsightAction } from '@/lib/insights';
import { createServerSupabase } from '@/lib/supabase/server';

// I1 PR 6: the coach's actions on insights, weekly drafts and the I1 rules. Each starts with requireCoach(); the
// database (act_on_insight, act_on_weekly_draft, save_automation_setting; 20261218100000_i1_insights.sql) checks coach,
// current client, two-step lock and paused clients again. Nothing is sent to a client except by `send` on a draft.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function actOnInsight(input: { id: string; action: InsightAction; note?: string }): Promise<{ ok: true; status: string } | ActionFailure> {
  await requireCoach();
  const where = 'action:insights.act';
  if (typeof input !== 'object' || input === null || typeof input.id !== 'string' || !UUID.test(input.id) || !isInsightAction(input.action)) return fail('request_invalid', where);
  if (input.note !== undefined && typeof input.note !== 'string') return fail('request_invalid', where);
  const note = input.note?.trim() ?? '';
  if (input.action === 'note' && note === '') return fail('field_required', where);
  if ((input.action === 'note' && note.length > 500) || (input.action === 'dismiss' && note.length > 200)) return fail('insight_note_long', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('act_on_insight', { p_insight_id: input.id, p_action: input.action, p_note: note });
  if (error) {
    const code =
      error.hint === 'closed' ? 'insight_closed'
      : error.hint === 'already_open' ? 'insight_open'
      : error.hint === 'note_long' ? 'insight_note_long'
      : error.code === '22023' || error.code === '55000' ? 'insight_invalid'
      : error.code === '42501' ? 'automation_client_removed'
      : 'insight_save_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/insights');
  return { ok: true, status: data };
}

export async function actOnDraft(input: { id: string; action: 'save' | 'discard' | 'send'; message?: string }): Promise<{ ok: true } | ActionFailure> {
  await requireCoach();
  const where = 'action:insights.draft';
  if (typeof input !== 'object' || input === null || typeof input.id !== 'string' || !UUID.test(input.id)) return fail('request_invalid', where);
  if (input.action !== 'save' && input.action !== 'discard' && input.action !== 'send') return fail('request_invalid', where);
  if (input.action !== 'discard') {
    if (typeof input.message !== 'string' || draftMessageIssue(input.message) !== null) return fail('draft_message_invalid', where);
  }
  const supabase = await createServerSupabase();
  const args = { p_draft_id: input.id, p_action: input.action };
  const { error } = await supabase.rpc('act_on_weekly_draft', input.action === 'discard' ? args : { ...args, p_message: input.message as string });
  if (error) {
    const code =
      error.hint === 'not_draft' ? 'draft_closed'
      : error.hint === 'bad_message' ? 'draft_message_invalid'
      : error.code === '42501' ? 'automation_client_removed'
      : error.code === '22023' ? 'request_invalid'
      : 'draft_save_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/insights');
  return { ok: true };
}

/** Turn one I1 rule on or off for all clients (the numbers are bounded; all start off). */
export async function saveInsightRule(input: { key: string; enabled: boolean; params: Record<string, unknown> }): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:insights.saveRule';
  if (typeof input !== 'object' || input === null || typeof input.enabled !== 'boolean' || !insightRuleOf(input.key)) return fail('automation_invalid', where);
  const params = cleanRuleParams(input.key, input.params ?? {});
  if (!params) return fail('automation_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('save_automation_setting', {
    p_workspace_id: workspaceId,
    p_client_id: null as unknown as string, // null = all clients (the generated type is not nullable)
    p_key: input.key,
    p_enabled: input.enabled,
    p_params: params,
    p_wording: {},
  });
  if (error) return failFor(error, error.code === '22023' ? 'automation_invalid' : 'automation_save_failed', where);
  revalidatePath('/automations');
  return { ok: true };
}
