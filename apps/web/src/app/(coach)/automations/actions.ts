'use server';

import { revalidatePath } from 'next/cache';
import type { Database } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { cleanParams, specOf, validateAutomationWording, type AutomationKey } from '@/lib/automations';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// A1 PR 3: switch ready-made automations on or off and schedule weekly check-ins. The workspace always comes from
// requireCoach(). The shared bounds and wording checks run here and again in the database (save_automation_setting /
// save_checkin_schedule, 20261214700000_a1_automations.sql), which also checks coach, current client, two-step lock and
// paused clients.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Json = NonNullable<Database['public']['Functions']['save_automation_setting']['Args']['p_params']>;

export type SaveAutomationInput = {
  /** null = all my clients (a separate message to each client, never a broadcast). */
  clientId: string | null;
  key: AutomationKey;
  /** null with a client = remove that client's own setting (back to the all-clients one). */
  enabled: boolean | null;
  params: Record<string, unknown>;
  /** null = the built-in text. */
  wording: { title: string; body: string } | null;
};

export async function saveAutomation(input: SaveAutomationInput): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:automations.save';
  if (typeof input !== 'object' || input === null) return fail('request_invalid', where);
  if (input.clientId !== null && (typeof input.clientId !== 'string' || !UUID.test(input.clientId))) return fail('request_invalid', where);
  if (input.enabled !== null && typeof input.enabled !== 'boolean') return fail('request_invalid', where);
  if (input.enabled === null && input.clientId === null) return fail('request_invalid', where);
  if (!specOf(input.key)) return fail('automation_invalid', where);
  const params = cleanParams(input.key, input.params ?? {});
  if (!params) return fail('automation_invalid', where);
  let wording: { title: string; body: string } | Record<string, never> = {};
  if (input.wording) {
    const issue = validateAutomationWording(input.wording);
    if (issue) return fail(issue.issue === 'banned' ? 'wording_banned' : 'wording_invalid', where);
    wording = { title: input.wording.title.trim(), body: input.wording.body.trim() };
  }
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('save_automation_setting', {
    p_workspace_id: workspaceId,
    p_client_id: input.clientId as string, // null = all clients (the generated type is not nullable)
    p_key: input.key,
    p_enabled: input.enabled as boolean, // null = reset this client (same)
    p_params: params as Json,
    p_wording: wording as Json,
  });
  if (error) {
    const code =
      error.hint === 'banned_word' ? 'wording_banned'
      : error.hint === 'client_topic' || error.hint === 'bad_wording' || error.hint === 'line_long' ? 'wording_invalid'
      : error.code === '22023' ? 'automation_invalid'
      : error.code === '42501' ? 'automation_client_removed'
      : 'automation_save_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/automations');
  return { ok: true };
}

export type SaveCheckinInput = { clientId: string; templateId: string; weekday: number; time: string; everyWeeks: number; enabled: boolean };

/** Quarter hours from 8:00 to 20:45, as the database requires. */
const TIME = /^(?:(?:08|09|1\d|20):(?:00|15|30|45))$/;

export async function saveCheckin(input: SaveCheckinInput): Promise<{ ok: true; nextRunAt: string | null } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:automations.saveCheckin';
  if (typeof input !== 'object' || input === null) return fail('request_invalid', where);
  const bad =
    typeof input.clientId !== 'string' || !UUID.test(input.clientId) ||
    typeof input.templateId !== 'string' || !UUID.test(input.templateId) ||
    !Number.isInteger(input.weekday) || input.weekday < 1 || input.weekday > 7 ||
    typeof input.time !== 'string' || !TIME.test(input.time) ||
    !Number.isInteger(input.everyWeeks) || input.everyWeeks < 1 || input.everyWeeks > 4 ||
    typeof input.enabled !== 'boolean';
  if (bad) return fail('checkin_invalid', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('save_checkin_schedule', {
    p_workspace_id: workspaceId,
    p_client_id: input.clientId,
    p_template_id: input.templateId,
    p_weekday: input.weekday,
    p_local_time: input.time,
    p_every_weeks: input.everyWeeks,
    p_enabled: input.enabled,
  });
  if (error) {
    const code =
      error.hint === 'no_zone' ? 'checkin_no_zone'
      : error.code === '42501' ? 'automation_client_removed'
      : error.code === '22023' ? 'checkin_invalid'
      : 'checkin_save_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/clients/[clientId]', 'layout');
  return { ok: true, nextRunAt: data ?? null };
}
