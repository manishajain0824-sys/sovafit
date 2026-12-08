'use server';

import { revalidatePath } from 'next/cache';
import {
  CLIENT_CSV_MAX_ROWS,
  InviteInput,
  InvitePlan,
  SendInvitesRequest,
  SendInvitesResponse,
  invitePlanArgs,
  invitePlanError,
  splitFullName,
  type ErrorCode,
  type IsoDate,
} from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { dateCode, todayError } from '@/lib/assign';
import { sendInChunks } from '@/lib/invite-chunks';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

/** Matches the CSV upload limit. */
const MAX_INVITES_PER_BATCH = CLIENT_CSV_MAX_ROWS;

export type SendInvitesOutcome =
  | { ok: true; results: SendInvitesResponse['results'] }
  | ActionFailure;

export async function sendInvites(invites: InviteInput[]): Promise<SendInvitesOutcome> {
  const { workspaceId } = await requireCoach(); // never trust a client-supplied workspace id
  // The CSV upload allows 200 rows in total; each call to the function is limited, so validate the whole list
  // here and send it in chunks.
  if (invites.length < 1 || invites.length > MAX_INVITES_PER_BATCH) {
    return fail('invite_email_invalid', 'action:clients.sendInvites');
  }
  const checked = invites.map((invite) => SendInvitesRequest.safeParse({ workspaceId, invites: [invite] }));
  if (checked.some((c) => !c.success)) return fail('invite_email_invalid', 'action:clients.sendInvites');

  const supabase = await createServerSupabase();
  const results = await sendInChunks(
    checked.map((c) => c.data!.invites[0]!),
    async (chunk) => {
      const body: SendInvitesRequest = { workspaceId, invites: chunk };
      const invoked = await supabase.functions.invoke<unknown>('send-invite', { body });
      if (invoked.error) return null;
      const response = SendInvitesResponse.safeParse(invoked.data);
      return response.success ? response.data.results : null;
    },
  );

  revalidatePath('/clients');
  return { ok: true, results };
}

export type InviteClientOutcome =
  | ActionFailure
  | {
      ok: true;
      result: SendInvitesResponse['results'][number];
      /** When the link stops working; null when no invite is open (for example they are already a client). */
      expiresAt: string | null;
      /** Set when the invite went out but the program or workouts could not be kept with it. */
      planError: ErrorCode | null;
      /** Set when a saved form couldn't be kept for the invite (it stays in Assessments › Forms › Filled). */
      formsError?: ErrorCode | null;
      /** Set when a saved in-person assessment couldn't be kept for the invite (it stays in Assessments › In person). */
      assessmentsError?: ErrorCode | null;
    };

/** Results where an open invite now exists for the email (so a plan can be kept with it). */
const INVITE_OPEN = new Set(['sent', 'resent', 'with_another_coach']);

/**
 * "Invite a client" with an optional plan: sends the invite (the same path as sendInvites), then keeps the program or
 * workouts with it (set_invite_plan); they go on the client's calendar when they join. The invite stands even if the
 * plan can't be kept: the coach is told to add it from the client's Training page instead.
 */
export async function inviteClient(input: { invite: InviteInput; plan: InvitePlan; today: IsoDate; formIds?: string[]; assessmentIds?: string[] }): Promise<InviteClientOutcome> {
  const { workspaceId } = await requireCoach();
  const invite = InviteInput.safeParse(input.invite);
  if (!invite.success) return fail('invite_email_invalid', 'action:clients.inviteClient');
  const plan = InvitePlan.safeParse(input.plan);
  if (!plan.success) return fail('invite_plan_invalid', 'action:clients.inviteClient');
  if (plan.data.kind !== 'none') {
    const badToday = todayError(input.today);
    if (badToday) return fail(badToday, 'action:clients.inviteClient');
    const badPlan = dateCode(invitePlanError(plan.data, input.today));
    if (badPlan) return fail(badPlan, 'action:clients.inviteClient');
  }

  const sent = await sendInvites([invite.data]);
  if (!sent.ok) return sent;
  const result = sent.results[0];
  if (!result) return fail('invite_send_failed', 'action:clients.inviteClient');
  if (!INVITE_OPEN.has(result.status)) return { ok: true, result, expiresAt: null, planError: null };

  const supabase = await createServerSupabase();
  const open = await supabase
    .from('client_invites')
    .select('id, expires_at')
    .eq('workspace_id', workspaceId)
    .eq('email', invite.data.email)
    .is('accepted_at', null)
    .maybeSingle();
  const row = open.error ? null : open.data;

  // Always set the plan, "Nothing yet" included: re-inviting the same email clears a plan chosen earlier, so a stale
  // one is never applied when they join.
  const kept = row ? await supabase.rpc('set_invite_plan', { p_invite_id: row.id, ...invitePlanArgs(plan.data) }) : null;
  // Saved forms the coach ticked (QN11): they wait for this invite and land on the client's Forms tab when they join.
  // Best effort: the invite stands either way, and the forms stay in Assessments › Forms › Filled if this fails.
  const formIds = (input.formIds ?? []).filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 20);
  // A form already kept for a different open invite stays with that one.
  let formsError: ErrorCode | null = null;
  let assessmentsError: ErrorCode | null = null;
  if (formIds.length > 0) {
    const kept = row
      ? await supabase
          .from('client_forms')
          .update({ pending_invite_id: row.id })
          .eq('workspace_id', workspaceId)
          .is('client_id', null)
          .in('id', formIds)
          .or(`pending_invite_id.is.null,pending_invite_id.eq.${row.id}`)
          .select('id')
      : null;
    if (!kept || kept.error || (kept.data ?? []).length < formIds.length) formsError = 'invite_forms_failed';
  }
  // Finished in-person assessments the coach ticked (AS5): linked to the person when they join (their Initial, or
  // under Past cycles). Best effort like the forms: they stay in Assessments › In person if this fails.
  const assessmentIds = (input.assessmentIds ?? []).filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 20);
  if (assessmentIds.length > 0) {
    const kept = row
      ? await supabase
          .from('assessments')
          .update({ pending_invite_id: row.id })
          .eq('workspace_id', workspaceId)
          .is('client_id', null)
          .eq('status', 'done')
          .in('id', assessmentIds)
          .or(`pending_invite_id.is.null,pending_invite_id.eq.${row.id}`)
          .select('id')
      : null;
    if (!kept || kept.error || (kept.data ?? []).length < assessmentIds.length) assessmentsError = 'invite_assessments_failed';
  }
  let planError: ErrorCode | null = null;
  if (plan.data.kind !== 'none' && (!kept || kept.error)) {
    planError = plan.data.kind === 'program' ? 'invite_plan_program_failed' : 'invite_plan_workouts_failed';
  }
  revalidatePath('/clients');
  return { ok: true, result, expiresAt: row?.expires_at ?? null, planError, formsError, assessmentsError };
}

export type SimpleOutcome = { ok: true } | ActionFailure;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Removes a client from the coach's workspace (soft: they move to Past clients). */
export async function removeClient(userId: string): Promise<SimpleOutcome> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(userId)) return fail('request_invalid', 'action:clients.removeClient');
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('remove_client', { p_workspace_id: workspaceId, p_user_id: userId });
  revalidatePath('/clients');
  revalidatePath('/clients/[clientId]', 'layout');
  // P0002: already removed (for example in another tab), which is the outcome the coach wanted.
  if (error && error.code !== 'P0002') return fail('client_remove_failed', 'action:clients.removeClient');
  return { ok: true };
}

/** Deletes a pending invite, so the link in the email stops working. Accepted invites are never touched. */
export async function cancelInvite(inviteId: string): Promise<SimpleOutcome> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(inviteId)) return fail('request_invalid', 'action:clients.cancelInvite');
  const supabase = await createServerSupabase();
  // RLS also limits this to the coach's own workspace.
  const { data, error } = await supabase
    .from('client_invites')
    .delete()
    .eq('id', inviteId)
    .eq('workspace_id', workspaceId)
    .is('accepted_at', null)
    .select('id');
  if (error) return failFor(error, 'invite_cancel_failed', 'action:clients.cancelInvite');
  // Nothing deleted: they accepted a moment ago (or it was already cancelled), so the link can't be stopped here.
  // Don't refresh the page yet: the row (and the dialog showing this message) would vanish. The dialog refreshes
  // the page when it is closed.
  if (data.length === 0) return fail('invite_already_used', 'action:clients.cancelInvite');
  revalidatePath('/clients');
  return { ok: true };
}

/** A pending invite's new name (one "Name" field: the first word is the first name). Saved as the coach leaves the field. */
export async function renameInvite(inviteId: string, name: string): Promise<SimpleOutcome> {
  await requireCoach();
  if (!UUID.test(inviteId)) return fail('request_invalid', 'action:clients.renameInvite');
  const { firstName, lastName } = splitFullName(typeof name === 'string' ? name : '');
  const checked = InviteInput.pick({ firstName: true, lastName: true }).safeParse({ firstName, lastName });
  if (!checked.success) return fail('invite_first_name_invalid', 'action:clients.renameInvite');
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('rename_invite', { p_invite_id: inviteId, p_first_name: checked.data.firstName, p_last_name: checked.data.lastName });
  if (error) {
    if (error.code === '55000') return fail('invite_already_used', 'action:clients.renameInvite');
    return fail('invite_rename_failed', 'action:clients.renameInvite');
  }
  revalidatePath('/clients');
  return { ok: true };
}

/** "Change plan" on a pending invite: replaces what it starts with (set_invite_plan, the same rules as the invite window). */
export async function updateInvitePlan(input: { inviteId: string; plan: InvitePlan; today: IsoDate }): Promise<SimpleOutcome> {
  await requireCoach();
  if (!UUID.test(input.inviteId)) return fail('request_invalid', 'action:clients.updateInvitePlan');
  const plan = InvitePlan.safeParse(input.plan);
  if (!plan.success) return fail('invite_plan_invalid', 'action:clients.updateInvitePlan');
  if (plan.data.kind !== 'none') {
    const badToday = todayError(input.today);
    if (badToday) return fail(badToday, 'action:clients.updateInvitePlan');
    const badPlan = dateCode(invitePlanError(plan.data, input.today));
    if (badPlan) return fail(badPlan, 'action:clients.updateInvitePlan');
  }
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('set_invite_plan', { p_invite_id: input.inviteId, ...invitePlanArgs(plan.data) });
  if (error) {
    if (error.code === '55000') return fail('invite_already_used', 'action:clients.updateInvitePlan');
    return fail('invite_plan_save_failed', 'action:clients.updateInvitePlan');
  }
  revalidatePath('/clients');
  return { ok: true };
}

export type ChangeEmailOutcome =
  | ActionFailure
  | {
      ok: true;
      result: SendInvitesResponse['results'][number];
      /** The new invite, once one is open for the new email (the old one is then cancelled). */
      inviteId: string | null;
      planError: ErrorCode | null;
      /** False when the old invite couldn't be cancelled: its link may still work. */
      oldCancelled: boolean;
      /**
       * Why the old invite was kept (with its plan) although the new one went out: the new one couldn't be looked up,
       * or its plan couldn't be copied. Null when it moved.
       */
      keptOld: 'lookup' | 'plan' | null;
    };

/**
 * "Save and resend to <new email>" on a pending invite: invites the new email the usual way (send-invite, with its
 * cooldown and limits), keeps the old invite's name and plan with it, then cancels the old invite so its link stops
 * working. Nothing changes when the new invite can't be sent (for example the email is already a client). At the
 * plan's client limit the invite moves to the new address in place instead (see below).
 */
export async function changeInviteEmail(input: { inviteId: string; email: string; today: IsoDate }): Promise<ChangeEmailOutcome> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(input.inviteId)) return fail('request_invalid', 'action:clients.changeInviteEmail');
  const supabase = await createServerSupabase();
  const { data: old, error: oldError } = await supabase
    .from('client_invites')
    .select('id, email, first_name, last_name, expires_at, client_invite_plan_items(program_id, workout_id, start_on, position)')
    .eq('id', input.inviteId)
    .eq('workspace_id', workspaceId)
    .is('accepted_at', null)
    .maybeSingle();
  if (oldError) return fail('invite_send_failed', 'action:clients.changeInviteEmail');
  if (!old) return fail('invite_already_used', 'action:clients.changeInviteEmail');
  const invite = InviteInput.safeParse({ email: input.email, firstName: old.first_name, lastName: old.last_name });
  if (!invite.success) return fail('invite_email_invalid', 'action:clients.changeInviteEmail');
  if (invite.data.email.toLowerCase() === old.email.toLowerCase()) return fail('invite_email_same', 'action:clients.changeInviteEmail');

  let sent = await sendInvites([invite.data]);
  if (!sent.ok) return sent;
  const result = sent.results[0];
  if (!result) return fail('invite_send_failed', 'action:clients.changeInviteEmail');
  // Coach billing step 4: at the plan's limit the new address needs the old invite's seat. The open invite itself moves
  // to the new address (move_invite_email: same row, so its seat, plan, forms and assessments stay; the old link stops
  // working), then goes out again: refreshing an open invite needs no seat. Nothing is deleted, so a failed send loses
  // nothing (the invite waits on the new address, where Resend works). An expired invite holds no seat: moving it would
  // not help, so nothing changes.
  if (result.status === 'client_limit') {
    if (!old.expires_at || new Date(old.expires_at).getTime() <= Date.now()) {
      return { ok: true, result, inviteId: null, planError: null, oldCancelled: false, keptOld: null };
    }
    const moved = await supabase.rpc('move_invite_email', { p_invite_id: old.id, p_email: invite.data.email });
    if (moved.error) {
      if (moved.error.code === '55000') return fail('invite_already_used', 'action:clients.changeInviteEmail');
      return { ok: true, result, inviteId: null, planError: null, oldCancelled: false, keptOld: null };
    }
    revalidatePath('/clients');
    sent = await sendInvites([invite.data]);
    const resent = sent.ok ? sent.results[0] : undefined;
    const after = resent ?? { email: invite.data.email, status: 'error' as const, message: "We couldn't send this email. Use Resend to try again." };
    return { ok: true, result: after, inviteId: old.id, planError: null, oldCancelled: true, keptOld: null };
  }
  if (!INVITE_OPEN.has(result.status)) {
    return { ok: true, result, inviteId: null, planError: null, oldCancelled: false, keptOld: null };
  }

  const fresh = await supabase
    .from('client_invites')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('email', invite.data.email)
    .is('accepted_at', null)
    .maybeSingle();
  const newId = fresh.error ? null : (fresh.data?.id ?? null);

  // The same plan, from today on (a day that has gone by would land on the day they join anyway).
  const today = todayError(input.today) ? null : input.today;
  const items = [...old.client_invite_plan_items].sort((a, b) => a.position - b.position);
  const day = (d: string) => (today && d < today ? today : d);
  const first = items[0];
  const plan: InvitePlan =
    first?.program_id
      ? { kind: 'program', programId: first.program_id, startOn: day(first.start_on) }
      : items.some((i) => i.workout_id)
        ? { kind: 'workouts', items: items.flatMap((i) => (i.workout_id ? [{ workoutId: i.workout_id, on: day(i.start_on) }] : [])) }
        : { kind: 'none' };
  // The new invite couldn't be looked up, or the plan couldn't be kept with it: the old invite stays as it is (its
  // plan safe, its link still working) and the window stays on it, saying so.
  if (!newId) {
    revalidatePath('/clients');
    return { ok: true, result, inviteId: null, planError: null, oldCancelled: false, keptOld: 'lookup' };
  }
  const kept = await supabase.rpc('set_invite_plan', { p_invite_id: newId, ...invitePlanArgs(plan) });
  if (kept.error && plan.kind !== 'none') {
    revalidatePath('/clients');
    return { ok: true, result, inviteId: null, planError: null, oldCancelled: false, keptOld: 'plan' };
  }
  // The old link stops working (checked: only a deleted row means it did).
  const gone = await supabase.from('client_invites').delete().eq('id', old.id).eq('workspace_id', workspaceId).is('accepted_at', null).select('id');
  const oldCancelled = !gone.error && gone.data.length > 0;
  revalidatePath('/clients');
  return { ok: true, result, inviteId: newId, planError: null, oldCancelled, keptOld: null };
}
