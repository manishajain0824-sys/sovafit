import type { Database, FormAnswer } from '@caltracker/shared';
import { isPausedRefusal, reportPausedRefusal } from './access';
import { FormRefusedError, type FormOp } from './form-queue';
import type { FormRow } from './forms-logic';
import { isDefiniteRefusal } from './form-send-error';
import { isNetworkFailure } from './network-failure';
import { supabase } from './supabase';

// The client's questionnaires (boards QN6, QN7). RLS lets a client read the forms sent to them (and coach-filled ones
// once complete) while a current client, upsert answers and set progress / submit on a form sent to them until it is
// submitted; then every write is refused (42501). See supabase/migrations/20261121011000_forms.sql.
// Answers are health data: errors here carry only the database code, never a value or a question.

const FORM_SELECT = 'id, name, snapshot, note, status, progress, filled_by, created_at';

type Row = {
  id: string;
  name: string;
  snapshot: unknown;
  note: string;
  status: string;
  progress: number;
  filled_by: string;
  created_at: string;
};

function toForm(r: Row): FormRow {
  return {
    id: r.id,
    name: r.name,
    snapshot: r.snapshot,
    note: r.note,
    status: r.status === 'submitted' ? 'submitted' : r.status === 'in_progress' ? 'in_progress' : 'sent',
    progress: r.progress,
    filledBy: r.filled_by === 'coach' ? 'coach' : 'client',
    createdAt: r.created_at,
  };
}

/** A failed read, without the server's message (it never holds answers, but stays out of reports anyway). */
const readFailed = (code: string | undefined) => new Error(`forms read failed${code ? ` (${code})` : ''}`);

/** The client's forms in the workspace the app is signed into, oldest first. Throws when they can't be read. */
export async function fetchMyForms(userId: string, workspaceId: string): Promise<FormRow[]> {
  const { data, error } = await supabase
    .from('client_forms')
    .select(FORM_SELECT)
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .order('created_at')
    .limit(100);
  if (error) throw readFailed(error.code);
  return (data as Row[]).map(toForm);
}

export type FormWithAnswers = { form: FormRow; answers: Array<{ questionId: string; value: unknown }> };

/** One form and its answers, or null when it isn't there (deleted, or not the client's). Throws when it can't be read. */
export async function fetchForm(formId: string): Promise<FormWithAnswers | null> {
  const [form, answers] = await Promise.all([
    supabase.from('client_forms').select(FORM_SELECT).eq('id', formId).maybeSingle(),
    supabase.from('client_form_answers').select('question_id, value').eq('form_id', formId),
  ]);
  if (form.error) throw readFailed(form.error.code);
  if (answers.error) throw readFailed(answers.error.code);
  if (!form.data) return null;
  return {
    form: toForm(form.data),
    answers: (answers.data ?? []).map((a) => ({ questionId: a.question_id, value: a.value })),
  };
}

/**
 * Only a definite refusal (form-send-error.ts: permission, constraint, not found) is dropped. No signal, timeouts, 5xx,
 * 429, an expired or lost sign-in (HTTP 401, whatever the code) and anything unknown stay a plain error, so the queue
 * keeps the answer and retries. `status` is the response's HTTP status. Also
 * client_paused (coach billing): the coach paused this account, so the answer waits and is sent once they are active.
 */
function sendError(error: { code?: string; message: string; hint?: string }, status: number): Error {
  if (isNetworkFailure(error)) return new Error('network');
  if (isPausedRefusal(error)) {
    reportPausedRefusal();
    return new Error('client_paused');
  }
  if (isDefiniteRefusal(error, status)) return new FormRefusedError(error.code || 'refused');
  return new Error('temporary');
}

async function saveAnswer(formId: string, questionId: string, value: FormAnswer): Promise<void> {
  // workspace_id comes from the form (a database trigger); the client may not set it, though the generated types list
  // it as required.
  const row = { form_id: formId, question_id: questionId, value } as unknown as Database['public']['Tables']['client_form_answers']['Insert'];
  const { error, status } = await supabase
    .from('client_form_answers')
    .upsert(row, { onConflict: 'form_id,question_id' });
  if (error) throw sendError(error, status);
}

async function saveProgress(formId: string, progress: number): Promise<void> {
  const { error, status } = await supabase.from('client_forms').update({ progress }).eq('id', formId);
  if (error) throw sendError(error, status);
}

async function submitForm(formId: string): Promise<void> {
  const { data, error, status } = await supabase.from('client_forms').update({ status: 'submitted' }).eq('id', formId).neq('status', 'submitted').select('id');
  if (error) {
    // Already submitted (an earlier try that never heard back): the lock refuses the update, but the form is sent.
    // Not on a 401: that "no permission" is a lost sign-in, and the look-up would be signed out too.
    if (error.code === '42501' && status !== 401 && (await isSubmitted(formId))) return;
    throw sendError(error, status);
  }
  if (data.length === 0 && !(await isSubmitted(formId))) throw new FormRefusedError('gone');
}

async function isSubmitted(formId: string): Promise<boolean> {
  const { data, error, status } = await supabase.from('client_forms').select('status').eq('id', formId).maybeSingle();
  if (error) throw sendError(error, status);
  return data?.status === 'submitted';
}

/** Sends one queued operation (form-queue.ts). */
export function sendFormOp(op: FormOp): Promise<void> {
  switch (op.kind) {
    case 'answer':
      return saveAnswer(op.formId, op.questionId, op.value);
    case 'progress':
      return saveProgress(op.formId, op.progress);
    case 'submit':
      return submitForm(op.formId);
  }
}
