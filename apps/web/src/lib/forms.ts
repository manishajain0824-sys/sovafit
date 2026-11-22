import 'server-only';
import { parseFormAnswer, parseFormDoc, type ClientFormStatus, type FormAnswers, type FormDoc } from '@caltracker/shared';
import type { createServerSupabase } from '@/lib/supabase/server';

// Questionnaires (boards QN1–QN8): what the coach's pages read. Everything goes through the coach's own session, so
// RLS (supabase/migrations/20261121011000_forms.sql) decides what comes back. Answers are health data: they are read
// here for the page only and never sent to analytics.

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

export type FormTemplate = {
  id: string;
  name: string;
  /** null when the stored document isn't one this version understands (shown as "can't open", never crashes). */
  doc: FormDoc | null;
  readyMade: boolean;
  updatedAt: string;
};

export type ClientFormSummary = {
  id: string;
  name: string;
  status: ClientFormStatus;
  filledBy: 'client' | 'coach';
  templateId: string | null;
  lineageId: string;
  version: number;
  progress: number;
  sections: number;
  flagCount: number;
  createdAt: string;
  submittedAt: string | null;
  remindedAt: string | null;
  reviewedAt: string | null;
};

export type ClientFormDetail = ClientFormSummary & { doc: FormDoc | null; note: string; answers: FormAnswers };

const TEMPLATE_COLUMNS = 'id, name, doc, ready_made, updated_at';

export async function loadFormTemplates(supabase: Supabase, workspaceId: string): Promise<FormTemplate[]> {
  const { data, error } = await supabase
    .from('form_templates')
    .select(TEMPLATE_COLUMNS)
    .eq('workspace_id', workspaceId)
    // The ready-made one first, then the most recently edited.
    .order('ready_made', { ascending: false })
    .order('updated_at', { ascending: false });
  if (error) throw new Error(`Could not load forms: ${error.message}`);
  return data.map((t) => ({ id: t.id, name: t.name, doc: parseFormDoc(t.doc), readyMade: t.ready_made, updatedAt: t.updated_at }));
}

export async function loadFormTemplate(supabase: Supabase, workspaceId: string, id: string): Promise<FormTemplate | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await supabase.from('form_templates').select(TEMPLATE_COLUMNS).eq('workspace_id', workspaceId).eq('id', id).maybeSingle();
  if (error) throw new Error(`Could not load the form: ${error.message}`);
  return data ? { id: data.id, name: data.name, doc: parseFormDoc(data.doc), readyMade: data.ready_made, updatedAt: data.updated_at } : null;
}

const SUMMARY_COLUMNS =
  'id, name, status, filled_by, template_id, lineage_id, version, progress, flag_count, created_at, submitted_at, reminded_at, reviewed_at, snapshot->sections';

type SummaryRow = {
  id: string;
  name: string;
  status: string;
  filled_by: string;
  template_id: string | null;
  lineage_id: string;
  version: number;
  progress: number;
  flag_count: number;
  created_at: string;
  submitted_at: string | null;
  reminded_at: string | null;
  reviewed_at: string | null;
  sections: unknown;
};

function toSummary(r: SummaryRow): ClientFormSummary {
  return {
    id: r.id,
    name: r.name,
    status: r.status as ClientFormStatus,
    filledBy: r.filled_by === 'coach' ? 'coach' : 'client',
    templateId: r.template_id,
    lineageId: r.lineage_id,
    version: r.version,
    progress: r.progress,
    sections: Array.isArray(r.sections) ? r.sections.length : 0,
    flagCount: r.flag_count,
    createdAt: r.created_at,
    submittedAt: r.submitted_at,
    remindedAt: r.reminded_at,
    reviewedAt: r.reviewed_at,
  };
}

/** Every form of the client, newest first (the Forms tab). */
export async function loadClientForms(supabase: Supabase, workspaceId: string, clientId: string): Promise<ClientFormSummary[]> {
  const { data, error } = await supabase
    .from('client_forms')
    .select(SUMMARY_COLUMNS)
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load forms: ${error.message}`);
  return (data as unknown as SummaryRow[]).map(toSummary);
}

/** One form with its frozen questions and the answers (the answers page). */
export async function loadClientForm(supabase: Supabase, workspaceId: string, clientId: string, formId: string): Promise<ClientFormDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(formId)) return null;
  const [form, answers] = await Promise.all([
    supabase
      .from('client_forms')
      .select(`${SUMMARY_COLUMNS}, snapshot, note`)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .eq('id', formId)
      .maybeSingle(),
    supabase.from('client_form_answers').select('question_id, value').eq('form_id', formId),
  ]);
  if (form.error) throw new Error(`Could not load the form: ${form.error.message}`);
  if (answers.error) throw new Error(`Could not load the answers: ${answers.error.message}`);
  if (!form.data) return null;
  const row = form.data as unknown as SummaryRow & { snapshot: unknown; note: string };
  const out: FormAnswers = {};
  for (const a of answers.data) {
    const v = parseFormAnswer(a.value);
    if (v) out[a.question_id] = v;
  }
  return { ...toSummary(row), doc: parseFormDoc(row.snapshot), note: row.note, answers: out };
}

export type SubmittedForm = { id: string; clientId: string; name: string; flagCount: number; submittedAt: string };

/** Forms clients sent that the coach hasn't opened yet (Home › Needs attention), newest first. */
export async function loadFormsToReview(supabase: Supabase, workspaceId: string): Promise<SubmittedForm[]> {
  const { data, error } = await supabase
    .from('client_forms')
    .select('id, client_id, name, flag_count, submitted_at')
    .eq('workspace_id', workspaceId)
    .eq('status', 'submitted')
    .eq('filled_by', 'client')
    .is('reviewed_at', null)
    .not('client_id', 'is', null)
    .order('submitted_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(`Could not load forms to review: ${error.message}`);
  return data.map((f) => ({ id: f.id, clientId: f.client_id ?? '', name: f.name, flagCount: f.flag_count, submittedAt: f.submitted_at ?? '' }));
}
