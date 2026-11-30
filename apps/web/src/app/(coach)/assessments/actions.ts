'use server';

import { revalidatePath } from 'next/cache';
import { ASSESSMENT_NOTE_MAX, FOOT_ARCHES, type FootArch } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadInitialKeys } from '../clients/[clientId]/assessments/load';

// The Assessments section (AS1–AS5): run an Initial for someone not in the app yet, add what was saved under their
// name to a client (and Undo), delete it. Every action starts with requireCoach(); the workspace id never comes from
// the browser. The database checks again (20261124200000_assessments_in_person.sql, all running as the coach): an
// unlinked one is the workspace's coaches' only, and linking needs a current client of the same workspace.
// Nothing here is sent to analytics or logs: names and results are health data.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[a-z][a-z0-9_]{1,60}$/;

const refresh = () => {
  revalidatePath('/assessments', 'layout');
  revalidatePath('/clients/[clientId]', 'layout');
  revalidatePath('/home');
};

export type StartInPersonInput = {
  personName: string;
  assessedOn: string;
  footArchLeft: FootArch | null;
  footArchRight: FootArch | null;
  note: string;
  testKeys: string[];
};

/** Starts an Initial for someone not in the app yet, saved under their name (AS4). Returns its id. */
export async function startInPersonAssessment(input: StartInPersonInput): Promise<{ ok: true; id: string } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const { personName, assessedOn, footArchLeft, footArchRight, note, testKeys } = input;
  const arch = (v: unknown) => v === null || (typeof v === 'string' && (FOOT_ARCHES as readonly string[]).includes(v));
  const name = typeof personName === 'string' ? personName.trim().replace(/\s+/g, ' ') : '';
  if (name.length === 0 || name.length > 80) return fail('assessment_name_required', 'action:assessments.startInPerson');
  if (
    typeof assessedOn !== 'string' || !DATE.test(assessedOn) || !arch(footArchLeft) || !arch(footArchRight) ||
    typeof note !== 'string' || note.trim().length > ASSESSMENT_NOTE_MAX || !Array.isArray(testKeys) ||
    testKeys.length === 0 || testKeys.length > 20 || !testKeys.every((k) => typeof k === 'string' && KEY.test(k)) ||
    new Set(testKeys).size !== testKeys.length
  ) {
    return fail('assessment_invalid', 'action:assessments.startInPerson');
  }
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('start_in_person_assessment', {
    p_workspace_id: workspaceId,
    p_person_name: name,
    p_assessed_on: assessedOn,
    // The generated types say string; the function takes null for "not recorded".
    p_foot_arch_left: footArchLeft as string,
    p_foot_arch_right: footArchRight as string,
    p_note: note.trim(),
    p_test_keys: testKeys,
  });
  if (error) return failFor(error, error.code === '42501' ? 'assessment_denied' : error.code === '22023' ? 'assessment_invalid' : 'assessment_start_failed', 'action:assessments.startInPerson');
  refresh();
  return { ok: true, id: data };
}

/** The Initial's tests, so a retest started from the Run box begins "Same as Initial" like on the client page. */
export async function retestDefaultKeys(cycleId: string): Promise<string[]> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(cycleId)) return [];
  return loadInitialKeys(await createServerSupabase(), workspaceId, cycleId);
}

export type AddedItem = { kind: 'assessment'; id: string; where: 'initial' | 'past' } | { kind: 'form'; id: string };

/**
 * Add to client (AS5): the ticked in-person assessments and filled forms move to the client. An assessment becomes
 * their Initial ("Done in person"), or goes under Past cycles when they already have one. Stops at the first refusal
 * and reports what moved, so the Undo takes back exactly that.
 */
export async function addInPersonToClient(input: { clientId: string; assessmentIds: string[]; formIds: string[] }): Promise<{ ok: true; added: AddedItem[] } | (ActionFailure & { added: AddedItem[] })> {
  await requireCoach();
  const { clientId } = input;
  const assessmentIds = Array.isArray(input.assessmentIds) ? input.assessmentIds.filter(isUuid).slice(0, 20) : [];
  const formIds = Array.isArray(input.formIds) ? input.formIds.filter(isUuid).slice(0, 20) : [];
  if (!isUuid(clientId) || assessmentIds.length + formIds.length === 0) return { ...fail('request_invalid', 'action:assessments.addToClient'), added: [] };
  const supabase = await createServerSupabase();
  const added: AddedItem[] = [];
  for (const id of assessmentIds) {
    const { data, error } = await supabase.rpc('attach_in_person_assessment', { p_assessment: id, p_client: clientId });
    if (error) {
      refresh();
      return { ...fail(error.code === '23514' ? 'assessment_add_unfinished' : 'assessment_add_failed', 'action:assessments.addToClient'), added };
    }
    added.push({ kind: 'assessment', id, where: data === 'past' ? 'past' : 'initial' });
  }
  for (const id of formIds) {
    const { data, error } = await supabase.rpc('attach_client_form', { p_form: id, p_client: clientId });
    if (error || !data) {
      refresh();
      return { ...fail('assessment_add_failed', 'action:assessments.addToClient'), added };
    }
    added.push({ kind: 'form', id });
  }
  refresh();
  return { ok: true, added };
}

/** The Undo of Add to client: everything that moved goes back to In person (assessments within a few minutes). */
export async function undoAddInPersonToClient(added: AddedItem[]): Promise<{ ok: true } | ActionFailure> {
  await requireCoach();
  if (!Array.isArray(added) || added.length > 40 || !added.every((a) => a && isUuid(a.id) && (a.kind === 'assessment' || a.kind === 'form'))) {
    return fail('request_invalid', 'action:assessments.undoAdd');
  }
  const supabase = await createServerSupabase();
  let failed = false;
  for (const item of added) {
    const { data, error } =
      item.kind === 'assessment'
        ? await supabase.rpc('detach_in_person_assessment', { p_assessment: item.id })
        : await supabase.rpc('detach_client_form', { p_form: item.id });
    if (error || !data) failed = true;
  }
  refresh();
  return failed ? fail('assessment_undo_failed', 'action:assessments.undoAdd') : { ok: true };
}

/** Delete… an in-person assessment not linked yet (the coach's own record, like a filled form). */
export async function deleteInPersonAssessment(id: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return fail('request_invalid', 'action:assessments.deleteInPerson');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('assessments').delete().eq('workspace_id', workspaceId).eq('id', id).is('client_id', null).select('id');
  if (error || data.length === 0) return fail('assessment_delete_failed', 'action:assessments.deleteInPerson');
  refresh();
  return { ok: true };
}
