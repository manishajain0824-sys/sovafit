'use server';

import { revalidatePath } from 'next/cache';
import { addDays, localToday, openFlagsNewestFirst, validateFlag, type ClientFlag, type FlagInput, type IsoDate } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { loadClientFlags } from '@/lib/client-flag-rows';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadClient } from './client';

// Flags on the client page (Overview card, later the Limitations & injuries tab). Every action starts with
// requireCoach() and takes the workspace from it, never from the browser. RLS does the real checking: only the coach
// of the workspace reads or writes, and only for a current client (a removed client's flags are read-only).

export type FlagOutcome = { ok: true } | ActionFailure;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const refresh = () => revalidatePath('/clients/[clientId]', 'layout');
const refusal = (code: string | undefined) => (code === '42501' ? ('records_client_removed' as const) : ('record_save_failed' as const));

/**
 * The coach's local today, as the browser sent it. The server can't know the coach's time zone, so it accepts any
 * date that is today somewhere on Earth (UTC yesterday to tomorrow).
 */
function checkToday(today: unknown): IsoDate | null {
  if (typeof today !== 'string' || !DATE.test(today)) return null;
  const utc = localToday('UTC');
  return today >= addDays(utc, -1) && today <= addDays(utc, 1) ? today : null;
}

/**
 * A new flag for a client, or (clientId null, assessmentId set) for someone not in the app yet, noted in their
 * in-person assessment's Limitations & injuries step: it moves to their client page with the assessment (AS4, AS5).
 */
export async function addFlag(clientId: string | null, input: FlagInput, today: string, assessmentId?: string): Promise<FlagOutcome> {
  const { workspaceId } = await requireCoach();
  const day = checkToday(today);
  const owner = clientId === null ? (typeof assessmentId === 'string' && UUID.test(assessmentId) ? { client_id: null, assessment_id: assessmentId } : null) : UUID.test(clientId) ? { client_id: clientId } : null;
  if (!owner || !day || typeof input !== 'object' || input === null) return fail('request_invalid', 'action:flags.add');
  const checked = validateFlag(
    { region: input.region ?? null, side: String(input.side), type: String(input.type), since: String(input.since), note: String(input.note ?? '') },
    day,
  );
  if (!checked.ok) return fail('field_format', 'action:flags.add');
  const supabase = await createServerSupabase();
  const { error } = await supabase.from('client_flags').insert({ workspace_id: workspaceId, ...owner, ...checked.value });
  if (error) return failFor(error, refusal(error.code), 'action:flags.add');
  refresh();
  if (clientId === null) revalidatePath('/assessments', 'layout');
  return { ok: true };
}

/** Resolved today (the coach's day), or open again (an undo, or the pain came back). */
export async function setFlagResolved(flagId: string, resolved: boolean, today: string): Promise<FlagOutcome> {
  const { workspaceId } = await requireCoach();
  const day = checkToday(today);
  if (!UUID.test(flagId) || typeof resolved !== 'boolean' || !day) return fail('request_invalid', 'action:flags.resolve');
  const supabase = await createServerSupabase();
  const row = resolved ? { status: 'resolved', resolved_on: day } : { status: 'open', resolved_on: null };
  const { data, error } = await supabase.from('client_flags').update(row).eq('id', flagId).eq('workspace_id', workspaceId).select('id');
  if (error) return failFor(error, refusal(error.code), 'action:flags.resolve');
  if (data.length === 0) return fail('note_gone', 'action:flags.resolve');
  refresh();
  revalidatePath('/assessments', 'layout');
  return { ok: true };
}

/** One client's first name and open flags, newest first: the builder's reminder inside the "+ New workout" sheet. */
export async function openFlagsFor(clientId: string): Promise<{ firstName: string; flags: ClientFlag[] } | null> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(clientId)) return null;
  const supabase = await createServerSupabase();
  const [client, flags] = await Promise.all([loadClient(supabase, workspaceId, clientId), loadClientFlags(supabase, workspaceId, [clientId], { openOnly: true })]);
  if (!client) return null;
  return { firstName: client.firstName, flags: openFlagsNewestFirst(flags.get(clientId) ?? []) };
}

/**
 * The coach looked at the client's flags: every client change (added / updated / healed in the iPhone app) he hasn't
 * seen leaves Home › Needs attention. Quietly does nothing for a bad id or nothing new.
 */
export async function markFlagsSeen(clientId: string): Promise<void> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(clientId)) return;
  const supabase = await createServerSupabase();
  // Home reads Needs attention in the browser (a shell page), so there is nothing to revalidate.
  await supabase
    .from('client_flags')
    .update({ coach_seen_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .not('client_changed_at', 'is', null)
    .is('coach_seen_at', null)
    .select('id');
}
